import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateAdminOverviewMetrics,
  buildSubscriptionPaymentTotalsMap,
} from './adminMetrics.ts';

test('aggregateAdminOverviewMetrics consolidates grouped restaurant, menu, user and subscription metrics', () => {
  const metrics = aggregateAdminOverviewMetrics({
    restaurantGroups: [
      { status: 'ACTIVE', _count: { id: 4 } },
      { status: 'DRAFT', _count: { id: 2 } },
      { status: 'SUSPENDED', _count: { id: 1 } },
    ],
    menuGroups: [
      { isPublished: true, _count: { id: 5 } },
      { isPublished: false, _count: { id: 2 } },
    ],
    userGroups: [
      { isActive: true, _count: { id: 12 } },
      { isActive: false, _count: { id: 3 } },
    ],
    subscriptionGroups: [
      { status: 'ACTIVE', plan: 'START', _count: { id: 1 } },
      { status: 'ACTIVE', plan: 'PRO', _count: { id: 2 } },
      { status: 'ACTIVE', plan: 'PREMIUM', _count: { id: 1 } },
      { status: 'PAST_DUE', plan: 'PRO', _count: { id: 1 } },
      { status: 'SUSPENDED', plan: 'START', _count: { id: 2 } },
    ],
    totalOrders: 48,
    pendingRenewalRequestsCount: 3,
    sponsoredRestaurantsCount: 2,
    totalPaymentsCount: 9,
    totalRevenueKz: 75000,
  });

  assert.equal(metrics.totalRestaurants, 7);
  assert.equal(metrics.activeRestaurants, 4);
  assert.equal(metrics.draftRestaurants, 2);
  assert.equal(metrics.suspendedRestaurants, 1);
  assert.equal(metrics.totalMenus, 7);
  assert.equal(metrics.publishedMenus, 5);
  assert.equal(metrics.totalUsers, 15);
  assert.equal(metrics.activeUsers, 12);
  assert.equal(metrics.totalOrders, 48);
  assert.equal(metrics.activeSubscriptions, 4);
  assert.equal(metrics.pastDueSubscriptions, 1);
  assert.equal(metrics.pendingRenewalRequestsCount, 3);
  assert.equal(metrics.sponsoredRestaurantsCount, 2);
  assert.equal(metrics.totalPaymentsCount, 9);
  assert.equal(metrics.totalRevenueKz, 75000);
  assert.deepEqual(metrics.planDistribution, {
    START: 1,
    PRO: 2,
    PREMIUM: 1,
  });
});

test('buildSubscriptionPaymentTotalsMap maps grouped payment sums and handles missing subscriptions cleanly', () => {
  const map = buildSubscriptionPaymentTotalsMap([
    { subscriptionId: 'sub-1', _count: { id: 3 }, _sum: { amountKz: 15000 } },
    { subscriptionId: 'sub-2', _count: { id: 1 }, _sum: { amountKz: null } },
  ]);

  assert.deepEqual(map.get('sub-1'), { paymentsCount: 3, totalPaidKz: 15000 });
  assert.deepEqual(map.get('sub-2'), { paymentsCount: 1, totalPaidKz: 0 });
  assert.equal(map.get('sub-missing'), undefined);
});
