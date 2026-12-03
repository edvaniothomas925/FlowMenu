import { Router } from 'express';
import type { Response } from 'express';
import { getPrismaClient } from '../db/prisma.ts';
import {
  requireAuth,
  requireRestaurantAccess,
  requireSuperAdmin,
} from '../middleware/auth.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import {
  requirePlanTeamQuota,
  requireRestaurantPlanContext,
} from '../middleware/planGate.ts';
import { getPilotBillingInfo } from '../config/env.ts';
import { logServerError } from '../security/logger.ts';
import { createRateLimiter } from '../security/rateLimit.ts';
import {
  buildPlanUpgradeErrorBody,
  syncExpiredSubscriptions,
} from '../services/subscriptionEnforcement.ts';
import {
  computeBillingCyclePricing,
  FREE_TRIAL_DAYS,
  getBillingCycleSpec,
  getCommercialPlanSpec,
  PLAN_LABELS,
} from '../../shared/health.ts';
import {
  buildRenewalSubmittedNotificationCopy,
  buildTeamAddedNotificationCopy,
} from '../../shared/notifications.ts';
import { getPlanEntitlements, resolveEffectivePlan } from '../../shared/planFeatures.ts';
import { evaluateSubscriptionAccess } from '../../shared/subscription.ts';
import {
  dispatchSystemNotifications,
  notifySuperAdmins,
} from '../services/notifications.ts';
import { ensureRestaurantPaymentColumnsOnce } from '../db/paymentSchemaSync.ts';
import { getMenuTemplateById } from '../../shared/menuTemplates.ts';
import {
  addMembershipSchema,
  applyMenuTemplateSchema,
  createRenewalRequestSchema,
  createRestaurantSchema,
  slugifyRestaurantName,
  updateMembershipSchema,
  updateRestaurantSchema,
  updateRestaurantStatusSchema,
  uuidParamSchema,
} from '../../shared/validation.ts';

const createRestaurantLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 15,
  keyPrefix: 'create_restaurant',
  message: 'Demasiados pedidos de criação de estabelecimento. Aguarde alguns minutos.',
});

const renewalRequestLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 12,
  keyPrefix: 'renewal_request',
  message: 'Demasiados envios de comprovativo em pouco tempo. Aguarde alguns minutos.',
});

export function createRestaurantsRouter(): Router {
  const router = Router();

  router.use(requireAuth);

  router.get('/', async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const statusParam = typeof req.query.status === 'string' ? req.query.status.trim() : '';

    try {
      const prisma = getPrismaClient();
      await ensureRestaurantPaymentColumnsOnce(prisma);
      await syncExpiredSubscriptions(prisma);
      const whereClause: Record<string, unknown> = {};

      if (auth.globalRole !== 'SUPER_ADMIN') {
        whereClause.memberships = {
          some: { userId: auth.userId },
        };
      }

      if (statusParam === 'DRAFT' || statusParam === 'ACTIVE' || statusParam === 'SUSPENDED') {
        whereClause.status = statusParam;
      }

      if (search) {
        whereClause.OR = [
          { name: { contains: search, mode: 'insensitive' } },
          { slug: { contains: search, mode: 'insensitive' } },
        ];
      }

      const restaurants = await prisma.restaurant.findMany({
        where: whereClause,
        orderBy: { createdAt: 'desc' },
        take: auth.globalRole === 'SUPER_ADMIN' ? 200 : 100,
        select: {
          id: true,
          name: true,
          slug: true,
          description: true,
          logoUrl: true,
          coverUrl: true,
          status: true,
          isSponsoredFeature: true,
          sponsoredUntil: true,
          createdAt: true,
          updatedAt: true,
          settings: {
            select: {
              whatsappNumber: true,
              phone: true,
              address: true,
              neighborhood: true,
              city: true,
              latitude: true,
              longitude: true,
              googleMapsUrl: true,
              openingHours: true,
              estimatedPrepMinutes: true,
              deliveryFeeKz: true,
              isOpenNow: true,
              instagramUrl: true,
              facebookUrl: true,
              acceptsDelivery: true,
              loyaltyEnabled: true,
              loyaltyTargetOrders: true,
              loyaltyRewardText: true,
              paymentBankName: true,
              paymentIban: true,
              paymentAccountHolder: true,
              paymentExpressPhone: true,
            },
          },
          menus: {
            orderBy: { createdAt: 'asc' },
            take: 1,
            select: {
              id: true,
              title: true,
              isPublished: true,
              publishedAt: true,
            },
          },
          _count: {
            select: {
              memberships: true,
              categories: true,
              products: true,
              orders: true,
            },
          },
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
          memberships: {
            where: { userId: auth.userId },
            select: {
              id: true,
              role: true,
              canManageOrders: true,
              canManageAvailability: true,
            },
          },
        },
      });

      const now = new Date();

      res.status(200).json({
        restaurants: restaurants.map((item) => {
          const latestSub = item.subscriptions[0]
            ? {
                ...item.subscriptions[0],
                monthlyFeeKz: Number(item.subscriptions[0].monthlyFeeKz),
              }
            : null;
          const billingStatus = evaluateSubscriptionAccess({
            restaurantStatus: item.status,
            subscription: latestSub,
            now,
          });
          const effectivePlan = resolveEffectivePlan(latestSub);
          const entitlements = getPlanEntitlements(effectivePlan);

          return {
            ...item,
            settings: item.settings
              ? {
                  ...item.settings,
                  deliveryFeeKz:
                    item.settings.deliveryFeeKz !== null
                      ? Number(item.settings.deliveryFeeKz)
                      : null,
                }
              : null,
            currentSubscription: latestSub,
            billingStatus,
            effectivePlan,
            entitlements,
            subscriptions: undefined,
            myMembership: item.memberships[0] ?? null,
            memberships: undefined,
          };
        }),
      });
    } catch (error: unknown) {
      console.error('[FlowMenu Restaurants List] Erro:', error instanceof Error ? error.message : 'ERROR');
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Não foi possível listar os estabelecimentos.',
      });
    }
  });

  router.post('/', createRestaurantLimiter, async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    const parsed = createRestaurantSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Dados do restaurante inválidos.',
      });
      return;
    }

    const data = parsed.data;
    const requestedSlug = data.slug || slugifyRestaurantName(data.name) || 'restaurante';

    try {
      const prisma = getPrismaClient();

      if (auth.globalRole !== 'SUPER_ADMIN') {
        const ownedCount = await prisma.membership.count({
          where: { userId: auth.userId, role: 'RESTAURANT_ADMIN' },
        });
        if (ownedCount >= 10) {
          res.status(403).json({
            error: 'TENANT_LIMIT_REACHED',
            message:
              'Atingiu o limite máximo de 10 estabelecimentos por conta. Contacte a FlowBusiness para contas multi-rede.',
          });
          return;
        }
      }

      let targetOwnerId = auth.userId;
      if (data.ownerEmail) {
        if (auth.globalRole !== 'SUPER_ADMIN') {
          res.status(403).json({
            error: 'FORBIDDEN',
            message: 'Apenas o Super Admin da FlowBusiness pode criar restaurantes para outro utilizador.',
          });
          return;
        }
        const targetUser = await prisma.user.findUnique({
          where: { email: data.ownerEmail },
          select: { id: true, isActive: true },
        });
        if (!targetUser || !targetUser.isActive) {
          res.status(404).json({
            error: 'OWNER_NOT_FOUND',
            message: 'O utilizador indicado como administrador deve registar uma conta primeiro.',
          });
          return;
        }
        targetOwnerId = targetUser.id;
      }

      const existingSlug = await prisma.restaurant.findUnique({
        where: { slug: requestedSlug },
        select: { id: true },
      });
      if (existingSlug) {
        res.status(409).json({
          error: 'SLUG_TAKEN',
          message: 'Já existe um restaurante com este identificador público (slug). Escolha outro.',
        });
        return;
      }

      const proPlanSpec = getCommercialPlanSpec('PRO');
      const trialNow = new Date();
      const trialExpiresAt = new Date(
        trialNow.getTime() + FREE_TRIAL_DAYS * 24 * 60 * 60 * 1000,
      );
      trialExpiresAt.setUTCHours(23, 59, 59, 999);

      const created = await prisma.$transaction(async (tx) => {
        const restaurant = await tx.restaurant.create({
          data: {
            name: data.name,
            slug: requestedSlug,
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
              create: {
                plan: 'PRO',
                status: 'ACTIVE',
                billingCycle: 'MONTHLY',
                setupFeeKz: '0.00',
                monthlyFeeKz: proPlanSpec.monthlyFeeKz.toFixed(2),
                startsAt: trialNow,
                expiresAt: trialExpiresAt,
                notes: `Teste piloto gratuito de ${FREE_TRIAL_DAYS} dias (Plano Pro · 0 Kz implantação)`,
              },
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

        return restaurant;
      });

      res.status(201).json({ restaurant: created });
    } catch (error: unknown) {
      console.error('[FlowMenu Create Restaurant] Erro:', error instanceof Error ? error.message : 'ERROR');
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao criar estabelecimento no PostgreSQL.',
      });
    }
  });

  router.get(
    '/:id',
    requireRestaurantAccess(['RESTAURANT_ADMIN', 'STAFF']),
    async (req: AuthenticatedRequest, res: Response) => {
      const restaurantId = String(req.params.id);
      try {
        const prisma = getPrismaClient();
        await syncExpiredSubscriptions(prisma, { restaurantId, force: true });
        const restaurant = await prisma.restaurant.findUnique({
          where: { id: restaurantId },
          select: {
            id: true,
            name: true,
            slug: true,
            description: true,
            logoUrl: true,
            coverUrl: true,
            status: true,
            isSponsoredFeature: true,
            sponsoredUntil: true,
            createdAt: true,
            updatedAt: true,
            settings: true,
            theme: true,
            _count: {
              select: {
                memberships: true,
                categories: true,
                products: true,
                orders: true,
              },
            },
            subscriptions: {
              orderBy: { createdAt: 'desc' },
              take: 1,
              select: {
                plan: true,
                status: true,
              },
            },
          },
        });

        if (!restaurant) {
          res.status(404).json({
            error: 'NOT_FOUND',
            message: 'Restaurante não encontrado.',
          });
          return;
        }

        const effectivePlan = resolveEffectivePlan(restaurant.subscriptions[0]);
        const entitlements = getPlanEntitlements(effectivePlan);

        res.status(200).json({
          restaurant: {
            ...restaurant,
            subscriptions: undefined,
            settings: restaurant.settings
              ? {
                  ...restaurant.settings,
                  deliveryFeeKz:
                    restaurant.settings.deliveryFeeKz !== null
                      ? Number(restaurant.settings.deliveryFeeKz)
                      : null,
                }
              : null,
          },
          myMembership: req.restaurantMembership ?? null,
          effectivePlan,
          entitlements,
        });
      } catch {
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Não foi possível carregar os dados do restaurante.',
        });
      }
    },
  );

  router.put(
    '/:id',
    requireRestaurantPlanContext({
      source: 'params',
      allowedRoles: ['RESTAURANT_ADMIN'],
      requireActiveBilling: true,
    }),
    async (req: AuthenticatedRequest, res: Response) => {
      const restaurantId = String(req.params.id);
      const parsed = updateRestaurantSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Dados de actualização inválidos.',
        });
        return;
      }

      const data = parsed.data;
      const billing = req.restaurantBilling!;

      try {
        const prisma = getPrismaClient();
        await ensureRestaurantPaymentColumnsOnce(prisma);
        const currentRecord = await prisma.restaurant.findUnique({
          where: { id: restaurantId },
          select: {
            logoUrl: true,
            coverUrl: true,
            settings: {
              select: {
                loyaltyEnabled: true,
                paymentBankName: true,
                paymentIban: true,
                paymentAccountHolder: true,
                paymentExpressPhone: true,
              },
            },
          },
        });

        if (!billing.entitlements.brandImages) {
          const logoChanged =
            data.logoUrl !== undefined &&
            Boolean(data.logoUrl) &&
            data.logoUrl !== (currentRecord?.logoUrl ?? '');
          const coverChanged =
            data.coverUrl !== undefined &&
            Boolean(data.coverUrl) &&
            data.coverUrl !== (currentRecord?.coverUrl ?? '');
          if (logoChanged || coverChanged) {
            res.status(403).json(buildPlanUpgradeErrorBody('brandImages', billing.effectivePlan));
            return;
          }
        }

        if (
          !billing.entitlements.loyaltyProgram &&
          data.loyaltyEnabled === true &&
          !currentRecord?.settings?.loyaltyEnabled
        ) {
          res
            .status(403)
            .json(buildPlanUpgradeErrorBody('loyaltyProgram', billing.effectivePlan));
          return;
        }

        if (!billing.entitlements.paymentCoordinates) {
          const bankChanged =
            data.paymentBankName !== undefined &&
            Boolean(data.paymentBankName) &&
            data.paymentBankName !== (currentRecord?.settings?.paymentBankName ?? '');
          const ibanChanged =
            data.paymentIban !== undefined &&
            Boolean(data.paymentIban) &&
            data.paymentIban !== (currentRecord?.settings?.paymentIban ?? '');
          const holderChanged =
            data.paymentAccountHolder !== undefined &&
            Boolean(data.paymentAccountHolder) &&
            data.paymentAccountHolder !== (currentRecord?.settings?.paymentAccountHolder ?? '');
          const expressChanged =
            data.paymentExpressPhone !== undefined &&
            Boolean(data.paymentExpressPhone) &&
            data.paymentExpressPhone !== (currentRecord?.settings?.paymentExpressPhone ?? '');
          if (bankChanged || ibanChanged || holderChanged || expressChanged) {
            res
              .status(403)
              .json(buildPlanUpgradeErrorBody('paymentCoordinates', billing.effectivePlan));
            return;
          }
        }

        if (data.slug) {
          const existingSlug = await prisma.restaurant.findFirst({
            where: {
              slug: data.slug,
              NOT: { id: restaurantId },
            },
            select: { id: true },
          });
          if (existingSlug) {
            res.status(409).json({
              error: 'SLUG_TAKEN',
              message: 'Este slug público já está em uso por outro restaurante.',
            });
            return;
          }
        }

        const updated = await prisma.restaurant.update({
          where: { id: restaurantId },
          data: {
            ...(data.name !== undefined ? { name: data.name } : {}),
            ...(data.slug !== undefined ? { slug: data.slug } : {}),
            ...(data.description !== undefined ? { description: data.description } : {}),
            ...(data.logoUrl !== undefined ? { logoUrl: data.logoUrl ? data.logoUrl : null } : {}),
            ...(data.coverUrl !== undefined ? { coverUrl: data.coverUrl ? data.coverUrl : null } : {}),
            settings: {
              upsert: {
                create: {
                  whatsappNumber: data.whatsappNumber ?? null,
                  phone: data.phone ?? null,
                  address: data.address ?? null,
                  neighborhood: data.neighborhood ?? null,
                  city: data.city ?? 'Luanda',
                  latitude: data.latitude ?? null,
                  longitude: data.longitude ?? null,
                  googleMapsUrl: data.googleMapsUrl ? data.googleMapsUrl : null,
                  openingHours: data.openingHours ?? null,
                  estimatedPrepMinutes: data.estimatedPrepMinutes ?? null,
                  deliveryFeeKz:
                    data.deliveryFeeKz !== undefined && data.deliveryFeeKz !== null
                      ? data.deliveryFeeKz.toFixed(2)
                      : null,
                  isOpenNow: data.isOpenNow ?? true,
                  instagramUrl: data.instagramUrl ? data.instagramUrl : null,
                  facebookUrl: data.facebookUrl ? data.facebookUrl : null,
                  acceptsDelivery: data.acceptsDelivery ?? true,
                  loyaltyEnabled: data.loyaltyEnabled ?? false,
                  loyaltyTargetOrders: data.loyaltyTargetOrders ?? 8,
                  loyaltyRewardText: data.loyaltyRewardText ?? null,
                  paymentBankName: data.paymentBankName ?? null,
                  paymentIban: data.paymentIban ?? null,
                  paymentAccountHolder: data.paymentAccountHolder ?? null,
                  paymentExpressPhone: data.paymentExpressPhone ?? null,
                },
                update: {
                  ...(data.whatsappNumber !== undefined ? { whatsappNumber: data.whatsappNumber } : {}),
                  ...(data.phone !== undefined ? { phone: data.phone } : {}),
                  ...(data.address !== undefined ? { address: data.address } : {}),
                  ...(data.neighborhood !== undefined ? { neighborhood: data.neighborhood } : {}),
                  ...(data.city !== undefined ? { city: data.city } : {}),
                  ...(data.latitude !== undefined ? { latitude: data.latitude } : {}),
                  ...(data.longitude !== undefined ? { longitude: data.longitude } : {}),
                  ...(data.googleMapsUrl !== undefined
                    ? { googleMapsUrl: data.googleMapsUrl ? data.googleMapsUrl : null }
                    : {}),
                  ...(data.openingHours !== undefined ? { openingHours: data.openingHours } : {}),
                  ...(data.estimatedPrepMinutes !== undefined
                    ? { estimatedPrepMinutes: data.estimatedPrepMinutes }
                    : {}),
                  ...(data.deliveryFeeKz !== undefined
                    ? {
                        deliveryFeeKz:
                          data.deliveryFeeKz !== null ? data.deliveryFeeKz.toFixed(2) : null,
                      }
                    : {}),
                  ...(data.isOpenNow !== undefined ? { isOpenNow: data.isOpenNow } : {}),
                  ...(data.instagramUrl !== undefined
                    ? { instagramUrl: data.instagramUrl ? data.instagramUrl : null }
                    : {}),
                  ...(data.facebookUrl !== undefined
                    ? { facebookUrl: data.facebookUrl ? data.facebookUrl : null }
                    : {}),
                  ...(data.acceptsDelivery !== undefined ? { acceptsDelivery: data.acceptsDelivery } : {}),
                  ...(data.loyaltyEnabled !== undefined ? { loyaltyEnabled: data.loyaltyEnabled } : {}),
                  ...(data.loyaltyTargetOrders !== undefined
                    ? { loyaltyTargetOrders: data.loyaltyTargetOrders }
                    : {}),
                  ...(data.loyaltyRewardText !== undefined
                    ? { loyaltyRewardText: data.loyaltyRewardText }
                    : {}),
                  ...(data.paymentBankName !== undefined
                    ? { paymentBankName: data.paymentBankName || null }
                    : {}),
                  ...(data.paymentIban !== undefined
                    ? { paymentIban: data.paymentIban || null }
                    : {}),
                  ...(data.paymentAccountHolder !== undefined
                    ? { paymentAccountHolder: data.paymentAccountHolder || null }
                    : {}),
                  ...(data.paymentExpressPhone !== undefined
                    ? { paymentExpressPhone: data.paymentExpressPhone || null }
                    : {}),
                },
              },
            },
          },
          select: {
            id: true,
            name: true,
            slug: true,
            description: true,
            logoUrl: true,
            coverUrl: true,
            status: true,
            settings: true,
            updatedAt: true,
          },
        });

        res.status(200).json({
          restaurant: {
            ...updated,
            settings: updated.settings
              ? {
                  ...updated.settings,
                  deliveryFeeKz:
                    updated.settings.deliveryFeeKz !== null
                      ? Number(updated.settings.deliveryFeeKz)
                      : null,
                }
              : null,
          },
        });
      } catch {
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao actualizar estabelecimento.',
        });
      }
    },
  );

  router.patch('/:id/status', requireSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const idCheck = uuidParamSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'ID do restaurante inválido.' });
      return;
    }

    const parsed = updateRestaurantStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Estado inválido.' });
      return;
    }

    try {
      const prisma = getPrismaClient();
      const updated = await prisma.restaurant.update({
        where: { id: idCheck.data },
        data: { status: parsed.data.status },
        select: { id: true, name: true, slug: true, status: true },
      });
      res.status(200).json({ restaurant: updated });
    } catch (error: unknown) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code ?? '')
          : '';
      if (code === 'P2025') {
        res.status(404).json({
          error: 'NOT_FOUND',
          message: 'Restaurante não encontrado.',
        });
        return;
      }
      logServerError('restaurant_update_status', error);
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao actualizar estado do restaurante.',
      });
    }
  });

  router.get(
    '/:id/memberships',
    requireRestaurantAccess(['RESTAURANT_ADMIN', 'STAFF']),
    async (req: AuthenticatedRequest, res: Response) => {
      const restaurantId = String(req.params.id);
      try {
        const prisma = getPrismaClient();
        const memberships = await prisma.membership.findMany({
          where: { restaurantId },
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            restaurantId: true,
            role: true,
            canManageOrders: true,
            canManageAvailability: true,
            createdAt: true,
            user: {
              select: {
                id: true,
                name: true,
                email: true,
                globalRole: true,
                isActive: true,
              },
            },
          },
        });

        res.status(200).json({ memberships });
      } catch {
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Não foi possível carregar os membros do restaurante.',
        });
      }
    },
  );

  router.post(
    '/:id/memberships',
    requireRestaurantPlanContext({
      source: 'params',
      allowedRoles: ['RESTAURANT_ADMIN'],
      requireActiveBilling: true,
    }),
    requirePlanTeamQuota(),
    async (req: AuthenticatedRequest, res: Response) => {
      const restaurantId = String(req.params.id);
      const parsed = addMembershipSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Dados de membro inválidos.',
        });
        return;
      }

      try {
        const prisma = getPrismaClient();
        const targetUser = await prisma.user.findUnique({
          where: { email: parsed.data.email },
          select: { id: true, name: true, email: true, isActive: true },
        });

        if (!targetUser) {
          res.status(404).json({
            error: 'USER_NOT_FOUND',
            message: 'Nenhuma conta encontrada com este email. O colaborador deve criar conta primeiro.',
          });
          return;
        }

        if (!targetUser.isActive) {
          res.status(400).json({
            error: 'ACCOUNT_DISABLED',
            message: 'A conta deste utilizador está desactivada.',
          });
          return;
        }

        const billing = req.restaurantBilling;
        const maxTeam = billing?.entitlements.maxTeamMembers ?? null;

        const outcome = await prisma.$transaction(async (tx) => {
          const existing = await tx.membership.findUnique({
            where: {
              userId_restaurantId: {
                userId: targetUser.id,
                restaurantId,
              },
            },
            select: { id: true },
          });

          if (existing) {
            return { error: 'MEMBERSHIP_EXISTS' as const };
          }

          if (maxTeam !== null) {
            const currentCount = await tx.membership.count({ where: { restaurantId } });
            if (currentCount >= maxTeam) {
              return { error: 'TEAM_QUOTA_REACHED' as const };
            }
          }

          const [restaurantInfo, membership] = await Promise.all([
            tx.restaurant.findUnique({
              where: { id: restaurantId },
              select: { name: true, slug: true },
            }),
            tx.membership.create({
              data: {
                userId: targetUser.id,
                restaurantId,
                role: parsed.data.role,
                canManageOrders: parsed.data.canManageOrders,
                canManageAvailability: parsed.data.canManageAvailability,
              },
              select: {
                id: true,
                restaurantId: true,
                role: true,
                canManageOrders: true,
                canManageAvailability: true,
                createdAt: true,
                user: {
                  select: {
                    id: true,
                    name: true,
                    email: true,
                    globalRole: true,
                    isActive: true,
                  },
                },
              },
            }),
          ]);

          return { restaurantInfo, membership };
        });

        if ('error' in outcome) {
          if (outcome.error === 'MEMBERSHIP_EXISTS') {
            res.status(409).json({
              error: 'MEMBERSHIP_EXISTS',
              message: 'Este utilizador já faz parte da equipa deste restaurante.',
            });
            return;
          }
          const currentPlan = billing?.effectivePlan ?? 'START';
          const requiredPlan = currentPlan === 'START' ? 'PRO' : 'PREMIUM';
          const nextLimitText =
            requiredPlan === 'PRO' ? 'até 3 utilizadores' : 'equipa ilimitada';
          res.status(403).json({
            error: 'PLAN_UPGRADE_REQUIRED',
            requiredPlan,
            currentPlan,
            feature: 'teamMembers',
            message: `O plano ${PLAN_LABELS[currentPlan]} permite no máximo ${maxTeam} membro(s) na equipa. Actualize para o plano ${PLAN_LABELS[requiredPlan]} para ter ${nextLimitText}.`,
          });
          return;
        }

        const { restaurantInfo, membership } = outcome;

        if (restaurantInfo && targetUser.id !== req.auth!.userId) {
          const copy = buildTeamAddedNotificationCopy({
            restaurantName: restaurantInfo.name,
            roleLabel:
              parsed.data.role === 'RESTAURANT_ADMIN' ? 'Administrador' : 'Equipa / Staff',
          });
          await dispatchSystemNotifications({
            prisma,
            userIds: [targetUser.id],
            restaurantId,
            restaurantName: restaurantInfo.name,
            restaurantSlug: restaurantInfo.slug,
            category: 'TEAM_ACCESS',
            audience: 'RESTAURANT',
            title: copy.title,
            message: copy.message,
            actionPath: '/painel?secao=overview',
            referenceId: membership.id,
          });
        }

        res.status(201).json({ membership });
      } catch (error: unknown) {
        if (
          typeof error === 'object' &&
          error !== null &&
          'code' in error &&
          (error as { code?: unknown }).code === 'P2002'
        ) {
          res.status(409).json({
            error: 'MEMBERSHIP_EXISTS',
            message: 'Este utilizador já faz parte da equipa deste restaurante.',
          });
          return;
        }
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao associar membro ao restaurante.',
        });
      }
    },
  );

  router.patch(
    '/:id/memberships/:membershipId',
    requireRestaurantPlanContext({
      source: 'params',
      allowedRoles: ['RESTAURANT_ADMIN'],
      requireActiveBilling: true,
    }),
    async (req: AuthenticatedRequest, res: Response) => {
      const restaurantId = String(req.params.id);
      const membershipCheck = uuidParamSchema.safeParse(req.params.membershipId);
      if (!membershipCheck.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: 'ID de associação inválido.' });
        return;
      }

      const parsed = updateMembershipSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Dados inválidos.' });
        return;
      }

      try {
        const prisma = getPrismaClient();
        const existing = await prisma.membership.findFirst({
          where: {
            id: membershipCheck.data,
            restaurantId,
          },
          select: { id: true, role: true },
        });

        if (!existing) {
          res.status(404).json({ error: 'NOT_FOUND', message: 'Associação não encontrada neste restaurante.' });
          return;
        }

        if (existing.role === 'RESTAURANT_ADMIN' && parsed.data.role === 'STAFF') {
          const adminCount = await prisma.membership.count({
            where: { restaurantId, role: 'RESTAURANT_ADMIN' },
          });
          if (adminCount <= 1 && req.auth!.globalRole !== 'SUPER_ADMIN') {
            res.status(400).json({
              error: 'LAST_ADMIN_PROTECTED',
              message: 'O restaurante deve manter pelo menos um administrador activo.',
            });
            return;
          }
        }

        const updated = await prisma.membership.update({
          where: { id: existing.id },
          data: {
            ...(parsed.data.role !== undefined ? { role: parsed.data.role } : {}),
            ...(parsed.data.canManageOrders !== undefined
              ? { canManageOrders: parsed.data.canManageOrders }
              : {}),
            ...(parsed.data.canManageAvailability !== undefined
              ? { canManageAvailability: parsed.data.canManageAvailability }
              : {}),
          },
          select: {
            id: true,
            restaurantId: true,
            role: true,
            canManageOrders: true,
            canManageAvailability: true,
            createdAt: true,
            user: {
              select: {
                id: true,
                name: true,
                email: true,
                globalRole: true,
                isActive: true,
              },
            },
          },
        });

        res.status(200).json({ membership: updated });
      } catch {
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao actualizar permissões do membro.',
        });
      }
    },
  );

  router.delete(
    '/:id/memberships/:membershipId',
    requireRestaurantPlanContext({
      source: 'params',
      allowedRoles: ['RESTAURANT_ADMIN'],
      requireActiveBilling: true,
    }),
    async (req: AuthenticatedRequest, res: Response) => {
      const restaurantId = String(req.params.id);
      const membershipCheck = uuidParamSchema.safeParse(req.params.membershipId);
      if (!membershipCheck.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: 'ID de associação inválido.' });
        return;
      }

      try {
        const prisma = getPrismaClient();
        const existing = await prisma.membership.findFirst({
          where: {
            id: membershipCheck.data,
            restaurantId,
          },
          select: { id: true, role: true },
        });

        if (!existing) {
          res.status(404).json({ error: 'NOT_FOUND', message: 'Membro não encontrado neste restaurante.' });
          return;
        }

        if (existing.role === 'RESTAURANT_ADMIN') {
          const adminCount = await prisma.membership.count({
            where: { restaurantId, role: 'RESTAURANT_ADMIN' },
          });
          if (adminCount <= 1 && req.auth!.globalRole !== 'SUPER_ADMIN') {
            res.status(400).json({
              error: 'LAST_ADMIN_PROTECTED',
              message: 'Não é possível remover o único administrador do restaurante.',
            });
            return;
          }
        }

        await prisma.membership.delete({ where: { id: existing.id } });
        res.status(200).json({ deleted: true });
      } catch {
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao remover membro do restaurante.',
        });
      }
    },
  );

  router.get(
    '/:id/subscription',
    requireRestaurantAccess(['RESTAURANT_ADMIN', 'STAFF']),
    async (req: AuthenticatedRequest, res: Response) => {
      const restaurantId = String(req.params.id);
      try {
        const prisma = getPrismaClient();
        await syncExpiredSubscriptions(prisma, { restaurantId, force: true });
        const [restaurantRecord, subscription] = await Promise.all([
          prisma.restaurant.findUnique({
            where: { id: restaurantId },
            select: { status: true },
          }),
          prisma.subscription.findFirst({
            where: { restaurantId },
            orderBy: { createdAt: 'desc' },
            select: {
              id: true,
              plan: true,
              status: true,
              billingCycle: true,
              setupFeeKz: true,
              monthlyFeeKz: true,
              startsAt: true,
              expiresAt: true,
              notes: true,
              createdAt: true,
              payments: {
                orderBy: { paidAt: 'desc' },
                take: 10,
                select: {
                  id: true,
                  amountKz: true,
                  method: true,
                  reference: true,
                  paidAt: true,
                },
              },
            },
          }),
        ]);

        const serializedSub = subscription
          ? {
              ...subscription,
              setupFeeKz: Number(subscription.setupFeeKz),
              monthlyFeeKz: Number(subscription.monthlyFeeKz),
              payments: subscription.payments.map((p) => ({
                ...p,
                amountKz: Number(p.amountKz),
              })),
            }
          : null;

        const billingStatus = evaluateSubscriptionAccess({
          restaurantStatus: restaurantRecord?.status ?? 'ACTIVE',
          subscription: serializedSub,
        });
        const effectivePlan = resolveEffectivePlan(serializedSub);
        const entitlements = getPlanEntitlements(effectivePlan);
        const billingInfo = getPilotBillingInfo(process.env);

        res.status(200).json({
          subscription: serializedSub,
          billingStatus,
          effectivePlan,
          entitlements,
          billingInfo,
        });
      } catch {
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Não foi possível carregar os dados do plano comercial.',
        });
      }
    },
  );

  router.get(
    '/:id/renewal-requests',
    requireRestaurantAccess(['RESTAURANT_ADMIN', 'STAFF']),
    async (req: AuthenticatedRequest, res: Response) => {
      const restaurantId = String(req.params.id);
      try {
        const prisma = getPrismaClient();
        const requests = await prisma.renewalRequest.findMany({
          where: { restaurantId },
          orderBy: { createdAt: 'desc' },
          take: 20,
          select: {
            id: true,
            plan: true,
            billingCycle: true,
            amountKz: true,
            method: true,
            reference: true,
            proofUrl: true,
            notes: true,
            status: true,
            reviewedAt: true,
            createdAt: true,
          },
        });

        res.status(200).json({
          renewalRequests: requests.map((item) => ({
            ...item,
            amountKz: Number(item.amountKz),
          })),
        });
      } catch {
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Não foi possível carregar o histórico de pedidos de renovação.',
        });
      }
    },
  );

  // Nota: Permitido mesmo quando a conta está SUSPENDED para que o proprietário possa regularizar a assinatura.
  router.post(
    '/:id/renewal-requests',
    renewalRequestLimiter,
    requireRestaurantAccess(['RESTAURANT_ADMIN']),
    async (req: AuthenticatedRequest, res: Response) => {
      const restaurantId = String(req.params.id);
      const parsed = createRenewalRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Dados do comprovativo inválidos.',
        });
        return;
      }

      const data = parsed.data;
      try {
        const prisma = getPrismaClient();
        const currentSub = await prisma.subscription.findFirst({
          where: { restaurantId },
          orderBy: { createdAt: 'desc' },
          select: { id: true, plan: true, monthlyFeeKz: true },
        });

        const pendingCount = await prisma.renewalRequest.count({
          where: { restaurantId, status: 'PENDING' },
        });
        if (pendingCount >= 3) {
          res.status(429).json({
            error: 'TOO_MANY_PENDING',
            message:
              'Já existem 3 pedidos de renovação pendentes para este restaurante. Aguarde a validação da FlowBusiness.',
          });
          return;
        }

        const planSpec = getCommercialPlanSpec(data.plan);
        const authoritativeMonthly =
          currentSub && currentSub.plan === data.plan && Number(currentSub.monthlyFeeKz) > 0
            ? Number(currentSub.monthlyFeeKz)
            : planSpec.monthlyFeeKz;
        const pricing = computeBillingCyclePricing(authoritativeMonthly, data.billingCycle);

        const [restaurantInfo, created] = await Promise.all([
          prisma.restaurant.findUnique({
            where: { id: restaurantId },
            select: { name: true, slug: true },
          }),
          prisma.renewalRequest.create({
            data: {
              restaurantId,
              subscriptionId: currentSub?.id ?? null,
              plan: data.plan,
              billingCycle: data.billingCycle,
              amountKz: pricing.totalAmountKz.toFixed(2),
              method: data.method,
              reference: data.reference,
              proofUrl: data.proofUrl ? data.proofUrl : null,
              notes: data.notes ? data.notes : null,
              status: 'PENDING',
            },
            select: {
              id: true,
              plan: true,
              billingCycle: true,
              amountKz: true,
              method: true,
              reference: true,
              proofUrl: true,
              notes: true,
              status: true,
              reviewedAt: true,
              createdAt: true,
            },
          }),
        ]);

        if (restaurantInfo) {
          const cycleSpec = getBillingCycleSpec(data.billingCycle);
          const copy = buildRenewalSubmittedNotificationCopy({
            restaurantName: restaurantInfo.name,
            planLabel: PLAN_LABELS[data.plan],
            cycleLabel: cycleSpec.shortLabel,
            amountKz: pricing.totalAmountKz,
          });
          await notifySuperAdmins({
            prisma,
            restaurantId,
            restaurantName: restaurantInfo.name,
            restaurantSlug: restaurantInfo.slug,
            category: 'RENEWAL_SUBMITTED',
            title: copy.title,
            message: copy.message,
            actionPath: '/painel?secao=admin_subscriptions',
            referenceId: created.id,
          });
        }

        res.status(201).json({
          renewalRequest: {
            ...created,
            amountKz: Number(created.amountKz),
          },
        });
      } catch {
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao submeter pedido de renovação.',
        });
      }
    },
  );

  router.post(
    '/:id/apply-template',
    requireRestaurantPlanContext({
      source: 'params',
      paramName: 'id',
      allowedRoles: ['RESTAURANT_ADMIN'],
      requireActiveBilling: true,
      requiredFeatures: ['menuTemplates'],
      accessDeniedMessage: 'Apenas administradores do restaurante podem importar modelos de cardápio.',
    }),
    async (req: AuthenticatedRequest, res: Response) => {
      const restaurantId = String(req.params.id);
      const parsed = applyMenuTemplateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Modelo de cardápio inválido.',
        });
        return;
      }

      const template = getMenuTemplateById(parsed.data.templateId);
      const shouldPublish = Boolean(parsed.data.publishMenu);

      try {
        const prisma = getPrismaClient();
        const result = await prisma.$transaction(async (tx) => {
          let menu = await tx.menu.findFirst({
            where: { restaurantId },
            orderBy: { createdAt: 'asc' },
          });

          if (!menu) {
            menu = await tx.menu.create({
              data: {
                restaurantId,
                title: 'Cardápio Principal',
                isPublished: shouldPublish,
                publishedAt: shouldPublish ? new Date() : null,
              },
            });
          } else if (shouldPublish && !menu.isPublished) {
            menu = await tx.menu.update({
              where: { id: menu.id },
              data: { isPublished: true, publishedAt: new Date() },
            });
          }

          const existingCategories = await tx.category.findMany({
            where: { restaurantId },
            select: { id: true, name: true, sortOrder: true },
          });
          const categoryMap = new Map(
            existingCategories.map((c) => [c.name.trim().toLowerCase(), c.id]),
          );
          let nextCatOrder =
            existingCategories.reduce((max, c) => Math.max(max, c.sortOrder), -1) + 1;

          const existingProducts = await tx.product.findMany({
            where: { restaurantId },
            select: { name: true, categoryId: true },
          });
          const existingProductKeys = new Set(
            existingProducts.map((p) => `${p.categoryId}:${p.name.trim().toLowerCase()}`),
          );

          let createdCategories = 0;
          let createdProducts = 0;

          for (const catSeed of template.categories) {
            const catKey = catSeed.name.trim().toLowerCase();
            let categoryId = categoryMap.get(catKey);
            if (!categoryId) {
              const createdCat = await tx.category.create({
                data: {
                  restaurantId,
                  menuId: menu.id,
                  name: catSeed.name,
                  description: catSeed.description,
                  sortOrder: nextCatOrder++,
                  isActive: true,
                },
                select: { id: true },
              });
              categoryId = createdCat.id;
              categoryMap.set(catKey, categoryId);
              createdCategories += 1;
            }

            let prodOrder = 0;
            for (const prodSeed of catSeed.products) {
              const prodKey = `${categoryId}:${prodSeed.name.trim().toLowerCase()}`;
              if (!existingProductKeys.has(prodKey)) {
                await tx.product.create({
                  data: {
                    restaurantId,
                    categoryId,
                    name: prodSeed.name,
                    description: prodSeed.description,
                    priceKz: prodSeed.priceKz.toFixed(2),
                    isAvailable: true,
                    isFeatured: Boolean(prodSeed.isFeatured),
                    sortOrder: prodOrder,
                  },
                });
                existingProductKeys.add(prodKey);
                createdProducts += 1;
              }
              prodOrder += 1;
            }
          }

          return {
            templateName: template.name,
            createdCategories,
            createdProducts,
            menu,
          };
        });

        res.status(201).json(result);
      } catch {
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Não foi possível importar o modelo de cardápio.',
        });
      }
    },
  );

  return router;
}
