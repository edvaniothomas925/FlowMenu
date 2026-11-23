import type { PrismaClient } from '@prisma/client';
import {
  evaluateSubscriptionAccess,
  type SubscriptionEvaluationResult,
} from '../../shared/subscription.ts';

const GLOBAL_SYNC_INTERVAL_MS = 15_000;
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

  await prisma.$transaction(async (tx) => {
    await tx.subscription.updateMany({
      where: { id: { in: expiredIds } },
      data: { status: 'SUSPENDED' },
    });

    for (const rId of affectedRestaurantIds) {
      const stillValidActive = await tx.subscription.count({
        where: {
          restaurantId: rId,
          status: 'ACTIVE',
          OR: [{ expiresAt: null }, { expiresAt: { gte: now } }],
        },
      });

      if (stillValidActive === 0) {
        await tx.restaurant.updateMany({
          where: {
            id: rId,
            status: { not: 'SUSPENDED' },
          },
          data: { status: 'SUSPENDED' },
        });
      }
    }
  });

  return expiredIds.length;
}

export async function checkRestaurantBillingAccess(
  prisma: PrismaClient,
  restaurantId: string,
  now: Date = new Date(),
): Promise<{
  allowed: boolean;
  evaluation: SubscriptionEvaluationResult;
  restaurantStatus: 'DRAFT' | 'ACTIVE' | 'SUSPENDED';
}> {
  await syncExpiredSubscriptions(prisma, { restaurantId, force: true, now });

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

  if (!restaurant) {
    return {
      allowed: false,
      restaurantStatus: 'SUSPENDED',
      evaluation: evaluateSubscriptionAccess({
        restaurantStatus: 'SUSPENDED',
        subscription: null,
        now,
      }),
    };
  }

  const latestSub = restaurant.subscriptions[0]
    ? {
        ...restaurant.subscriptions[0],
        monthlyFeeKz: Number(restaurant.subscriptions[0].monthlyFeeKz),
      }
    : null;

  const evaluation = evaluateSubscriptionAccess({
    restaurantStatus: restaurant.status,
    subscription: latestSub,
    now,
  });

  if (evaluation.isSuspended && restaurant.status !== 'SUSPENDED') {
    await prisma.restaurant.update({
      where: { id: restaurantId },
      data: { status: 'SUSPENDED' },
    });
  }

  return {
    allowed: !evaluation.isSuspended,
    evaluation,
    restaurantStatus: evaluation.isSuspended ? 'SUSPENDED' : restaurant.status,
  };
}
