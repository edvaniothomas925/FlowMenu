import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canCustomerCancelOrder,
  computeCustomerOrderStats,
  computeOpenTableTabSummary,
  extractHabitualProductIds,
  formatSplitBillShareMessage,
  parseStoredOptionIds,
} from './customerExperience.ts';

test('canCustomerCancelOrder only allows PENDING orders', () => {
  assert.equal(canCustomerCancelOrder('PENDING'), true);
  assert.equal(canCustomerCancelOrder('CONFIRMED'), false);
  assert.equal(canCustomerCancelOrder('PREPARING'), false);
  assert.equal(canCustomerCancelOrder('READY'), false);
  assert.equal(canCustomerCancelOrder('COMPLETED'), false);
  assert.equal(canCustomerCancelOrder('CANCELLED'), false);
});

test('parseStoredOptionIds sanitizes JSON arrays cleanly', () => {
  assert.deepEqual(parseStoredOptionIds(['opt-b', 'opt-a', 'opt-a', '  ', 123]), ['opt-b', 'opt-a']);
  assert.deepEqual(parseStoredOptionIds(null), []);
});

test('computeCustomerOrderStats counts active/completed/cancelled and month spending accurately', () => {
  const now = new Date('2026-11-26T12:00:00Z');
  const stats = computeCustomerOrderStats(
    [
      {
        restaurantId: 'r1',
        status: 'PREPARING',
        totalKz: 8500,
        createdAt: '2026-11-26T10:00:00Z',
      },
      {
        restaurantId: 'r1',
        status: 'COMPLETED',
        totalKz: 12000,
        createdAt: '2026-11-10T14:00:00Z',
      },
      {
        restaurantId: 'r2',
        status: 'CANCELLED',
        totalKz: 9000,
        createdAt: '2026-11-05T18:00:00Z',
      },
      {
        restaurantId: 'r2',
        status: 'COMPLETED',
        totalKz: 5000,
        createdAt: '2026-10-20T18:00:00Z',
      },
    ],
    now,
  );

  assert.equal(stats.activeOrdersCount, 1);
  assert.equal(stats.completedOrdersCount, 2);
  assert.equal(stats.cancelledOrdersCount, 1);
  assert.equal(stats.monthSpentKz, 20500);
  assert.equal(stats.uniqueRestaurantsCount, 2);
});

test('computeOpenTableTabSummary aggregates active table orders and formats split bill message', () => {
  const now = new Date('2026-11-26T15:00:00Z');
  const tab = computeOpenTableTabSummary(
    [
      {
        id: 'o1',
        orderNumber: 'FM-101',
        tableLabel: 'Mesa 04',
        fulfillmentType: 'MESA',
        status: 'CONFIRMED',
        totalKz: 6000,
        createdAt: '2026-11-26T13:30:00Z',
        items: [{ productName: 'Churrasco Misto', quantity: 1, subtotalKz: 6000 }],
      },
      {
        id: 'o2',
        orderNumber: 'FM-102',
        tableLabel: 'Mesa 04',
        fulfillmentType: 'MESA',
        status: 'READY',
        totalKz: 4000,
        createdAt: '2026-11-26T14:15:00Z',
        items: [{ productName: 'Sumo Natural', quantity: 2, subtotalKz: 4000 }],
      },
      {
        id: 'o3',
        orderNumber: 'FM-100',
        tableLabel: 'Mesa 04',
        fulfillmentType: 'MESA',
        status: 'CANCELLED',
        totalKz: 3000,
        createdAt: '2026-11-26T14:00:00Z',
        items: [{ productName: 'Cerveja', quantity: 2, subtotalKz: 3000 }],
      },
    ],
    now,
    12,
  );

  assert.ok(tab);
  assert.equal(tab.tableLabel, 'Mesa 04');
  assert.equal(tab.ordersCount, 2);
  assert.equal(tab.itemsCount, 3);
  assert.equal(tab.totalKz, 10000);

  const shareText = formatSplitBillShareMessage({
    restaurantName: 'Tasca da Ilha',
    tableLabel: tab.tableLabel,
    orders: tab.orders,
    totalKz: tab.totalKz,
    splitCount: 2,
    paymentExpressPhone: '923000111',
  });
  assert.match(shareText, /Tasca da Ilha/);
  assert.match(shareText, /Mesa 04/);
  assert.match(shareText, /Divisão \(2 pessoas\):/);
  assert.match(shareText, /923000111/);
});

test('extractHabitualProductIds ranks most ordered available dishes excluding cancelled orders', () => {
  const available = new Set(['p1', 'p2', 'p3']);
  const ids = extractHabitualProductIds(
    [
      {
        status: 'COMPLETED',
        items: [
          { productId: 'p2', quantity: 3 },
          { productId: 'p1', quantity: 1 },
        ],
      },
      {
        status: 'CANCELLED',
        items: [{ productId: 'p3', quantity: 10 }],
      },
      {
        status: 'COMPLETED',
        items: [{ productId: 'p1', quantity: 4 }],
      },
    ],
    available,
    4,
  );

  assert.deepEqual(ids, ['p1', 'p2']);
});
