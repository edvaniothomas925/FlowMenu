import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateAccountRestaurantQuota,
  type OwnedRestaurantBillingSnapshot,
} from './restaurantQuota.ts';
import type { PlanTierId, SubscriptionStatusId } from './health.ts';

function makeOwned(
  id: string,
  plan: PlanTierId,
  status: SubscriptionStatusId = 'ACTIVE',
  expiresAt: string | null = '2026-12-31T23:59:59.999Z',
  restaurantStatus: 'ACTIVE' | 'DRAFT' | 'SUSPENDED' = 'ACTIVE',
): OwnedRestaurantBillingSnapshot {
  return {
    restaurantId: id,
    restaurantStatus,
    subscription: {
      id: `sub-${id}`,
      plan,
      status,
      billingCycle: 'MONTHLY',
      monthlyFeeKz: plan === 'START' ? 3000 : plan === 'PRO' ? 5000 : 10000,
      startsAt: '2026-11-01T00:00:00.000Z',
      expiresAt,
    },
  };
}

const NOW = new Date('2026-12-08T12:00:00.000Z');

test('evaluateAccountRestaurantQuota allows creating the 1st establishment across START, PRO, and PREMIUM plans', () => {
  for (const plan of ['START', 'PRO', 'PREMIUM'] as const) {
    const quota = evaluateAccountRestaurantQuota({
      globalRole: 'USER',
      ownedRestaurants: [],
      declaredPlan: plan,
      now: NOW,
    });
    assert.equal(quota.used, 0);
    assert.equal(quota.canCreate, true);
    assert.equal(quota.reason, 'FIRST_RESTAURANT_OK');
    assert.equal(quota.effectivePlan, plan);
  }
});

test('evaluateAccountRestaurantQuota blocks 2nd establishment on START (1/1) and recommends PRO', () => {
  const quota = evaluateAccountRestaurantQuota({
    globalRole: 'USER',
    ownedRestaurants: [makeOwned('r1', 'START')],
    now: NOW,
  });

  assert.equal(quota.used, 1);
  assert.equal(quota.limit, 1);
  assert.equal(quota.canCreate, false);
  assert.equal(quota.reason, 'PLAN_LIMIT_REACHED');
  assert.equal(quota.effectivePlan, 'START');
  assert.equal(quota.requiredPlan, 'PRO');
  assert.match(quota.message ?? '', /Pro/i);
});

test('evaluateAccountRestaurantQuota allows additional establishments within PRO (3) and PREMIUM (10) limits and blocks at ceiling', () => {
  const proOne = evaluateAccountRestaurantQuota({
    globalRole: 'USER',
    ownedRestaurants: [makeOwned('r1', 'PRO')],
    now: NOW,
  });
  assert.equal(proOne.canCreate, true);
  assert.equal(proOne.used, 1);
  assert.equal(proOne.limit, 3);
  assert.equal(proOne.reason, 'WITHIN_PLAN_LIMIT');

  const proThree = evaluateAccountRestaurantQuota({
    globalRole: 'USER',
    ownedRestaurants: [makeOwned('r1', 'PRO'), makeOwned('r2', 'PRO'), makeOwned('r3', 'PRO')],
    now: NOW,
  });
  assert.equal(proThree.canCreate, false);
  assert.equal(proThree.used, 3);
  assert.equal(proThree.limit, 3);
  assert.equal(proThree.reason, 'PLAN_LIMIT_REACHED');
  assert.equal(proThree.requiredPlan, 'PREMIUM');

  const premiumNine = evaluateAccountRestaurantQuota({
    globalRole: 'USER',
    ownedRestaurants: Array.from({ length: 9 }, (_, i) => makeOwned(`p-${i}`, 'PREMIUM')),
    now: NOW,
  });
  assert.equal(premiumNine.canCreate, true);
  assert.equal(premiumNine.used, 9);
  assert.equal(premiumNine.limit, 10);

  const premiumTen = evaluateAccountRestaurantQuota({
    globalRole: 'USER',
    ownedRestaurants: Array.from({ length: 10 }, (_, i) => makeOwned(`p-${i}`, 'PREMIUM')),
    now: NOW,
  });
  assert.equal(premiumTen.canCreate, false);
  assert.equal(premiumTen.used, 10);
  assert.equal(premiumTen.limit, 10);
  assert.equal(premiumTen.reason, 'PLAN_LIMIT_REACHED');
  assert.equal(premiumTen.requiredPlan, null);
});

test('evaluateAccountRestaurantQuota honors PAST_DUE grace period before expiration and blocks expired or suspended accounts', () => {
  const pastDueValid = evaluateAccountRestaurantQuota({
    globalRole: 'USER',
    ownedRestaurants: [makeOwned('r1', 'PRO', 'PAST_DUE', '2026-12-15T23:59:59.999Z')],
    now: NOW,
  });
  assert.equal(pastDueValid.canCreate, true);
  assert.equal(pastDueValid.isSuspended, false);
  assert.equal(pastDueValid.anchorSubscription?.status, 'PAST_DUE');

  const expired = evaluateAccountRestaurantQuota({
    globalRole: 'USER',
    ownedRestaurants: [makeOwned('r1', 'PRO', 'ACTIVE', '2026-12-01T23:59:59.999Z')],
    now: NOW,
  });
  assert.equal(expired.canCreate, false);
  assert.equal(expired.isSuspended, true);
  assert.equal(expired.reason, 'SUBSCRIPTION_SUSPENDED');

  const cancelled = evaluateAccountRestaurantQuota({
    globalRole: 'USER',
    ownedRestaurants: [makeOwned('r1', 'PREMIUM', 'CANCELLED', '2026-12-31T23:59:59.999Z')],
    now: NOW,
  });
  assert.equal(cancelled.canCreate, false);
  assert.equal(cancelled.isSuspended, true);
  assert.equal(cancelled.reason, 'SUBSCRIPTION_SUSPENDED');
});
