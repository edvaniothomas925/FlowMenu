import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getStaffDashboardSections,
  isStaffDashboardSectionVisible,
} from './dashboardAccess.ts';

test('STAFF without operational permissions only sees overview and assigned establishments', () => {
  assert.deepEqual(
    getStaffDashboardSections({
      canManageOrders: false,
      canManageAvailability: false,
      ordersFeatureEnabled: true,
    }),
    ['overview', 'restaurants'],
  );
});

test('STAFF with order permission sees Orders only when the restaurant plan enables it', () => {
  const access = {
    canManageOrders: true,
    canManageAvailability: false,
    ordersFeatureEnabled: true,
  };
  assert.deepEqual(getStaffDashboardSections(access), ['overview', 'orders', 'restaurants']);
  assert.equal(isStaffDashboardSectionVisible('orders', access), true);
  assert.equal(
    isStaffDashboardSectionVisible('orders', { ...access, ordersFeatureEnabled: false }),
    false,
  );
});

test('STAFF with availability permission sees Products without gaining admin areas', () => {
  const access = {
    canManageOrders: false,
    canManageAvailability: true,
    ordersFeatureEnabled: true,
  };
  assert.deepEqual(getStaffDashboardSections(access), ['overview', 'products', 'restaurants']);
  for (const hidden of ['categories', 'theme', 'qrcode', 'settings', 'memberships', 'billing']) {
    assert.equal(isStaffDashboardSectionVisible(hidden, access), false, hidden);
  }
});

test('STAFF with both operational permissions sees both allowed work areas', () => {
  assert.deepEqual(
    getStaffDashboardSections({
      canManageOrders: true,
      canManageAvailability: true,
      ordersFeatureEnabled: true,
    }),
    ['overview', 'orders', 'products', 'restaurants'],
  );
});
