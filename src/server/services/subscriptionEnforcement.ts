import type { PrismaClient } from '../../generated/prisma/client.ts';
import type { PlanTierId } from '../../shared/health.ts';
import {
  buildPlanUpgradeMessage,
  getPlanEntitlements,
  getRequiredPlanForFeature,
  resolveEffectivePlan,
  type PlanEntitlements,
  type PlanFeatureKey,
} from '../../shared/planFeatures.ts';
import {
  evaluateSubscriptionAccess,
  type SubscriptionEvaluationResult,
} from '../../shared/subscription.ts';

export function buildPlanUpgradeErrorBody(
  feature: PlanFeatureKey,
  currentPlan: PlanTierId,
) {
  return {
    error: 'PLAN_UPGRADE_REQUIRED' as const,
    requiredPlan: getRequiredPlanForFeature(feature),
    currentPlan,
    feature,
    message: buildPlanUpgradeMessage(feature, currentPlan),
  };
}

const GLOBAL_SYNC_INTERVAL_MS = 60_000;
let lastGlobalSyncAt = 0;

export async function syncExpiredSubscriptions(
  prisma: PrismaClient,
  options?: { restaurantId?: string; force?: boolean; now?: Date },
): Promise<number> {
  const now = options?.now ?? new Date();
  const restaurantId = options?.restaurantId;

  if (!restaurantId && !options?.force) {
    const elapsed = Date.now() - lastGlobalSyncAt;
    if (elapsed < GLOBAL_SYNC_INTERVAL_MS) {
      return 0;
    }
    lastGlobalSyncAt = Date.now();
  }

  const expiredSubs = await prisma.subscription.findMany({
    where: {
      ...(restaurantId ? { restaurantId } : {}),
      status: { in: ['ACTIVE', 'PAST_DUE'] },
      expiresAt: { lt: now },
    },
    select: {
      id: true,
      restaurantId: true,
    },
  });

  if (expiredSubs.length === 0) {
    return 0;
  }

  const expiredIds = expiredSubs.map((s) => s.id);
  const affectedRestaurantIds = Array.from(new Set(expiredSubs.map((s) => s.restaurantId)));

  await prisma.$transaction(
    async (tx) => {
      await tx.subscription.updateMany({
        where: { id: { in: expiredIds } },
        data: { status: 'SUSPENDED' },
      });

      const stillActiveSubs = await tx.subscription.findMany({
        where: {
          restaurantId: { in: affectedRestaurantIds },
          status: 'ACTIVE',
          OR: [{ expiresAt: null }, { expiresAt: { gte: now } }],
        },
        select: { restaurantId: true },
        distinct: ['restaurantId'],
      });

      const activeRestaurantIds = new Set(stillActiveSubs.map((item) => item.restaurantId));
      const restaurantsToSuspend = affectedRestaurantIds.filter(
        (id) => !activeRestaurantIds.has(id),
      );

      if (restaurantsToSuspend.length > 0) {
        await tx.restaurant.updateMany({
          where: {
            id: { in: restaurantsToSuspend },
            status: { not: 'SUSPENDED' },
          },
          data: { status: 'SUSPENDED' },
        });
      }
    },
    { maxWait: 5000, timeout: 10000 },
  );

  return expiredIds.length;
}

export interface LoadedBillingRestaurantRecord {
  status: 'DRAFT' | 'ACTIVE' | 'SUSPENDED';
  subscriptions: Array<{
    id: string;
    plan: PlanTierId;
    status: 'ACTIVE' | 'PAST_DUE' | 'SUSPENDED' | 'CANCELLED';
    monthlyFeeKz: { toString(): string } | number;
    startsAt: Date;
    expiresAt: Date | null;
  }>;
}

export async function resolveLoadedRestaurantBillingAccess(
  prisma: PrismaClient,
  restaurantId: string,
  restaurant: LoadedBillingRestaurantRecord | null,
  now: Date = new Date(),
): Promise<{
  allowed: boolean;
  evaluation: SubscriptionEvaluationResult;
  restaurantStatus: 'DRAFT' | 'ACTIVE' | 'SUSPENDED';
  effectivePlan: PlanTierId;
  entitlements: PlanEntitlements;
}> {
  if (!restaurant) {
    return {
      allowed: false,
      restaurantStatus: 'SUSPENDED',
      effectivePlan: 'START',
      entitlements: getPlanEntitlements('START'),
      evaluation: evaluateSubscriptionAccess({
        restaurantStatus: 'SUSPENDED',
        subscription: null,
        now,
      }),
    };
  }

  const latestSubRaw = restaurant.subscriptions[0] ?? null;
  const latestSub = latestSubRaw
    ? {
        ...latestSubRaw,
        monthlyFeeKz: Number(latestSubRaw.monthlyFeeKz),
      }
    : null;

  const evaluation = evaluateSubscriptionAccess({
    restaurantStatus: restaurant.status,
    subscription: latestSub,
    now,
  });

  if (
    evaluation.isExpired &&
    latestSub &&
    (latestSub.status === 'ACTIVE' || latestSub.status === 'PAST_DUE')
  ) {
    await syncExpiredSubscriptions(prisma, { restaurantId, force: true, now });
  } else if (evaluation.isSuspended && restaurant.status !== 'SUSPENDED') {
    await prisma.restaurant.update({
      where: { id: restaurantId },
      data: { status: 'SUSPENDED' },
    });
  }

  const effectivePlan = resolveEffectivePlan(latestSub);
  const entitlements = getPlanEntitlements(effectivePlan);

  return {
    allowed: !evaluation.isSuspended,
    evaluation,
    restaurantStatus: evaluation.isSuspended ? 'SUSPENDED' : restaurant.status,
    effectivePlan,
    entitlements,
  };
}

export async function checkRestaurantBillingAccess(
  prisma: PrismaClient,
  restaurantId: string,
  now: Date = new Date(),
): Promise<{
  allowed: boolean;
  evaluation: SubscriptionEvaluationResult;
  restaurantStatus: 'DRAFT' | 'ACTIVE' | 'SUSPENDED';
  effectivePlan: PlanTierId;
  entitlements: PlanEntitlements;
}> {
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: restaurantId },
    select: {
      status: true,
      subscriptions: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: {
          id: true,
          plan: true,
          status: true,
          monthlyFeeKz: true,
          startsAt: true,
          expiresAt: true,
        },
      },
    },
  });

  return resolveLoadedRestaurantBillingAccess(prisma, restaurantId, restaurant, now);
}
