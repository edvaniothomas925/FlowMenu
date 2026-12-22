import type { Prisma, PrismaClient } from '../../generated/prisma/client.ts';
import {
  FREE_TRIAL_DAYS,
  getCommercialPlanSpec,
  PLAN_LABELS,
} from '../../shared/health.ts';
import type { BillingCycleId, PlanTierId, SubscriptionStatusId } from '../../shared/health.ts';
import {
  evaluateAccountRestaurantQuota,
  type AccountRestaurantQuotaSummary,
  type OwnedRestaurantBillingSnapshot,
} from '../../shared/restaurantQuota.ts';
import type { GlobalRole, RestaurantStatus } from '../../types/auth.ts';

type PrismaReader = PrismaClient | Prisma.TransactionClient;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function fetchOwnedRestaurantBillingSnapshots(
  prisma: PrismaReader,
  userId: string,
): Promise<OwnedRestaurantBillingSnapshot[]> {
  const memberships = await prisma.membership.findMany({
    where: {
      userId,
      role: 'RESTAURANT_ADMIN',
    },
    select: {
      restaurant: {
        select: {
          id: true,
          status: true,
          subscriptions: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: {
              id: true,
              plan: true,
              status: true,
              billingCycle: true,
              monthlyFeeKz: true,
              startsAt: true,
              expiresAt: true,
            },
          },
        },
      },
    },
  });

  return memberships.map((item) => {
    const latestSub = item.restaurant.subscriptions[0];
    return {
      restaurantId: item.restaurant.id,
      restaurantStatus: item.restaurant.status as RestaurantStatus,
      subscription: latestSub
        ? {
            id: latestSub.id,
            plan: latestSub.plan as PlanTierId,
            status: latestSub.status as SubscriptionStatusId,
            billingCycle: latestSub.billingCycle as BillingCycleId,
            monthlyFeeKz: Number(latestSub.monthlyFeeKz),
            startsAt: latestSub.startsAt,
            expiresAt: latestSub.expiresAt,
          }
        : null,
    };
  });
}

export async function resolveUserAccountRestaurantQuota(
  prisma: PrismaReader,
  params: {
    userId: string;
    globalRole: GlobalRole;
    now?: Date;
  },
): Promise<AccountRestaurantQuotaSummary> {
  if (params.globalRole === 'SUPER_ADMIN') {
    return evaluateAccountRestaurantQuota({
      globalRole: params.globalRole,
      ownedRestaurants: [],
      now: params.now,
    });
  }

  const ownedRestaurants = await fetchOwnedRestaurantBillingSnapshots(prisma, params.userId);
  return evaluateAccountRestaurantQuota({
    globalRole: params.globalRole,
    ownedRestaurants,
    now: params.now,
  });
}

export function buildQuotaExceededHttpPayload(quota: AccountRestaurantQuotaSummary): {
  status: number;
  body: Record<string, unknown>;
} {
  if (quota.reason === 'SUBSCRIPTION_SUSPENDED') {
    return {
      status: 403,
      body: {
        error: 'SUBSCRIPTION_SUSPENDED',
        currentPlan: quota.effectivePlan,
        used: quota.used,
        limit: quota.limit,
        message:
          quota.message ??
          'A subscrição da sua conta está expirada ou suspensa. Regularize a mensalidade antes de criar novos estabelecimentos.',
      },
    };
  }

  if (quota.requiredPlan) {
    return {
      status: 403,
      body: {
        error: 'PLAN_UPGRADE_REQUIRED',
        feature: 'multiRestaurants',
        requiredPlan: quota.requiredPlan,
        currentPlan: quota.effectivePlan,
        used: quota.used,
        limit: quota.limit,
        message:
          quota.message ??
          `Atingiu o limite de estabelecimentos do seu plano actual. Actualize para o plano ${PLAN_LABELS[quota.requiredPlan]}.`,
      },
    };
  }

  return {
    status: 403,
    body: {
      error: 'TENANT_LIMIT_REACHED',
      currentPlan: quota.effectivePlan,
      used: quota.used,
      limit: quota.limit,
      message:
        quota.message ??
        'Atingiu o limite máximo de 10 estabelecimentos por conta. Contacte a FlowBusiness para contas multi-rede.',
    },
  };
}

export interface CreateRestaurantInputData {
  name: string;
  slug: string;
  description?: string;
  whatsappNumber?: string;
  phone?: string;
  address?: string;
  neighborhood?: string;
  city?: string;
  openingHours?: string;
  ownerEmail?: string;
}

export type CreateRestaurantOutcome =
  | {
      ok: true;
      restaurant: {
        id: string;
        name: string;
        slug: string;
        description: string | null;
        status: RestaurantStatus;
        createdAt: Date;
        settings: unknown;
      };
      accountQuota: AccountRestaurantQuotaSummary;
    }
  | {
      ok: false;
      status: number;
      body: Record<string, unknown>;
    };

async function acquireOwnerUserRowLock(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<void> {
  const maybeRaw = tx as unknown as {
    $queryRaw?: (strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;
  };
  if (typeof maybeRaw.$queryRaw === 'function' && UUID_REGEX.test(userId)) {
    await maybeRaw.$queryRaw`SELECT id FROM "users" WHERE id = ${userId}::uuid FOR UPDATE`;
  }
}

export async function createRestaurantWithQuotaGuard(params: {
  prisma: PrismaClient;
  auth: { userId: string; globalRole: GlobalRole };
  data: CreateRestaurantInputData;
  now?: Date;
}): Promise<CreateRestaurantOutcome> {
  const { prisma, auth, data } = params;
  const now = params.now ?? new Date();

  let targetOwnerId = auth.userId;
  if (data.ownerEmail) {
    if (auth.globalRole !== 'SUPER_ADMIN') {
      return {
        ok: false,
        status: 403,
        body: {
          error: 'FORBIDDEN',
          message:
            'Apenas o Super Admin da FlowBusiness pode criar restaurantes para outro utilizador.',
        },
      };
    }

    const targetUser = await prisma.user.findUnique({
      where: { email: data.ownerEmail },
      select: { id: true, isActive: true },
    });

    if (!targetUser || !targetUser.isActive) {
      return {
        ok: false,
        status: 404,
        body: {
          error: 'OWNER_NOT_FOUND',
          message: 'O utilizador indicado como administrador deve registar uma conta primeiro.',
        },
      };
    }

    targetOwnerId = targetUser.id;
  }

  const existingSlug = await prisma.restaurant.findUnique({
    where: { slug: data.slug },
    select: { id: true },
  });
  if (existingSlug) {
    return {
      ok: false,
      status: 409,
      body: {
        error: 'SLUG_TAKEN',
        message: 'Já existe um restaurante com este identificador público (slug). Escolha outro.',
      },
    };
  }

  const outcome = await prisma.$transaction(async (tx): Promise<CreateRestaurantOutcome> => {
    let preCreateQuota: AccountRestaurantQuotaSummary;

    if (auth.globalRole !== 'SUPER_ADMIN') {
      await acquireOwnerUserRowLock(tx, targetOwnerId);

      const ownerUser = await tx.user.findUnique({
        where: { id: targetOwnerId },
        select: { id: true, isActive: true },
      });
      if (!ownerUser || !ownerUser.isActive) {
        return {
          ok: false,
          status: 401,
          body: {
            error: 'ACCOUNT_DISABLED',
            message: 'Conta de utilizador inexistente ou desactivada.',
          },
        };
      }

      const ownedSnapshots = await fetchOwnedRestaurantBillingSnapshots(tx, targetOwnerId);
      preCreateQuota = evaluateAccountRestaurantQuota({
        globalRole: auth.globalRole,
        ownedRestaurants: ownedSnapshots,
        now,
      });

      if (!preCreateQuota.canCreate) {
        const errorPayload = buildQuotaExceededHttpPayload(preCreateQuota);
        return {
          ok: false,
          status: errorPayload.status,
          body: errorPayload.body,
        };
      }
    } else {
      preCreateQuota = evaluateAccountRestaurantQuota({
        globalRole: 'SUPER_ADMIN',
        ownedRestaurants: [],
        now,
      });
    }

    // Re-check slug collision inside the locked transaction window in case another tenant took it concurrently.
    const slugInTx = await tx.restaurant.findUnique({
      where: { slug: data.slug },
      select: { id: true },
    });
    if (slugInTx) {
      return {
        ok: false,
        status: 409,
        body: {
          error: 'SLUG_TAKEN',
          message: 'Já existe um restaurante com este identificador público (slug). Escolha outro.',
        },
      };
    }

    const useInheritedAccountSubscription =
      auth.globalRole !== 'SUPER_ADMIN' &&
      preCreateQuota.used >= 1 &&
      preCreateQuota.anchorSubscription !== null;

    let subscriptionCreateData: {
      plan: PlanTierId;
      status: SubscriptionStatusId;
      billingCycle: BillingCycleId;
      setupFeeKz: string;
      monthlyFeeKz: string;
      startsAt: Date;
      expiresAt: Date | null;
      notes: string;
    };

    if (useInheritedAccountSubscription && preCreateQuota.anchorSubscription) {
      const anchor = preCreateQuota.anchorSubscription;
      const planSpec = getCommercialPlanSpec(anchor.plan);
      subscriptionCreateData = {
        plan: anchor.plan,
        status: anchor.status === 'PAST_DUE' ? 'PAST_DUE' : 'ACTIVE',
        billingCycle: anchor.billingCycle,
        setupFeeKz: '0.00',
        monthlyFeeKz: planSpec.monthlyFeeKz.toFixed(2),
        startsAt: now,
        expiresAt: anchor.expiresAtIso ? new Date(anchor.expiresAtIso) : null,
        notes: `Estabelecimento adicional vinculado ao plano ${PLAN_LABELS[anchor.plan]} da conta.`,
      };
    } else {
      const proPlanSpec = getCommercialPlanSpec('PRO');
      const trialExpiresAt = new Date(now.getTime() + FREE_TRIAL_DAYS * 24 * 60 * 60 * 1000);
      trialExpiresAt.setUTCHours(23, 59, 59, 999);

      subscriptionCreateData = {
        plan: 'PRO',
        status: 'ACTIVE',
        billingCycle: 'MONTHLY',
        setupFeeKz: '0.00',
        monthlyFeeKz: proPlanSpec.monthlyFeeKz.toFixed(2),
        startsAt: now,
        expiresAt: trialExpiresAt,
        notes: `Teste piloto gratuito de ${FREE_TRIAL_DAYS} dias (Plano Pro · 0 Kz implantação)`,
      };
    }

    const restaurant = await tx.restaurant.create({
      data: {
        name: data.name,
        slug: data.slug,
        description: data.description ?? null,
        status: 'ACTIVE',
        menus: {
          create: {
            title: 'Cardápio Principal',
            isPublished: false,
          },
        },
        theme: {
          create: {},
        },
        settings: {
          create: {
            whatsappNumber: data.whatsappNumber ?? null,
            phone: data.phone ?? null,
            address: data.address ?? null,
            neighborhood: data.neighborhood ?? null,
            city: data.city ?? 'Luanda',
            openingHours: data.openingHours ?? null,
          },
        },
        subscriptions: {
          create: subscriptionCreateData,
        },
      },
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        status: true,
        createdAt: true,
        settings: true,
      },
    });

    const shouldAttachMembership = auth.globalRole !== 'SUPER_ADMIN' || Boolean(data.ownerEmail);
    if (shouldAttachMembership) {
      await tx.membership.create({
        data: {
          userId: targetOwnerId,
          restaurantId: restaurant.id,
          role: 'RESTAURANT_ADMIN',
          canManageOrders: true,
          canManageAvailability: true,
        },
      });
    }

    const updatedQuota =
      auth.globalRole === 'SUPER_ADMIN'
        ? preCreateQuota
        : evaluateAccountRestaurantQuota({
            globalRole: auth.globalRole,
            ownedRestaurants: [
              ...(await fetchOwnedRestaurantBillingSnapshots(tx, targetOwnerId)),
            ],
            now,
          });

    return {
      ok: true,
      restaurant: {
        ...restaurant,
        status: restaurant.status as RestaurantStatus,
      },
      accountQuota: updatedQuota,
    };
  });

  return outcome;
}
