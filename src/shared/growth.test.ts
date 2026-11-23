import test from 'node:test';
import assert from 'node:assert/strict';
import { computeBillingCyclePricing, FREE_TRIAL_DAYS } from './health.ts';
import {
  computeRestaurantAnalytics,
  evaluateLoyaltyProgress,
  formatDailyClosingWhatsappReport,
  isSponsorActive,
} from './growth.ts';
import {
  computeOrderSummary,
  extractMenuTargetFromQrValue,
  formatWhatsappOrderMessage,
} from './order.ts';

test('FREE_TRIAL_DAYS and computeBillingCyclePricing calculate multi-month bonus cycles', () => {
  assert.equal(FREE_TRIAL_DAYS, 14);

  const monthly = computeBillingCyclePricing(5000, 'MONTHLY');
  assert.equal(monthly.days, 30);
  assert.equal(monthly.totalAmountKz, 5000);
  assert.equal(monthly.savingsKz, 0);

  const quarterly = computeBillingCyclePricing(5000, 'QUARTERLY');
  assert.equal(quarterly.days, 105);
  assert.equal(quarterly.totalAmountKz, 15000); // 3 months billed, 3.5 months active
  assert.equal(quarterly.savingsKz, 2500);

  const semiannual = computeBillingCyclePricing(5000, 'SEMIANNUAL');
  assert.equal(semiannual.days, 180);
  assert.equal(semiannual.totalAmountKz, 25000); // pay 5, get 6
  assert.equal(semiannual.savingsKz, 5000);
});

test('extractMenuTargetFromQrValue captures table number (?mesa=) safely', () => {
  assert.deepEqual(
    extractMenuTargetFromQrValue('https://flowmenu.ao/menu/sabores-de-benguela?mesa=04'),
    { slug: 'sabores-de-benguela', tableLabel: '04' },
  );
  assert.deepEqual(
    extractMenuTargetFromQrValue('/menu/cantina-baia?mesa=VIP%202'),
    { slug: 'cantina-baia', tableLabel: 'VIP 2' },
  );
  assert.equal(extractMenuTargetFromQrValue('javascript:alert(1)'), null);
});

test('computeOrderSummary separates cart lines with different selected options and computes promos', () => {
  const productMap = new Map([
    [
      'p1',
      {
        id: 'p1',
        name: 'Mufete Completo',
        priceKz: 7000,
        promoPriceKz: 6000,
        optionsJson: [
          {
            id: 'g1',
            name: 'Peixe',
            required: true,
            maxSelect: 1,
            choices: [
              { id: 'c1', name: 'Cacusso', priceDeltaKz: 0 },
              { id: 'c2', name: 'Garoupa', priceDeltaKz: 1500 },
            ],
          },
        ],
      },
    ],
  ]);

  const result = computeOrderSummary(
    [
      { productId: 'p1', quantity: 1, selectedOptionIds: ['c1'] },
      { productId: 'p1', quantity: 2, selectedOptionIds: ['c2'] },
      { productId: 'p1', quantity: 1, selectedOptionIds: ['c1'] },
    ],
    productMap,
  );

  assert.equal(result.lines.length, 2);
  assert.equal(result.lines[0]?.quantity, 2);
  assert.equal(result.lines[0]?.unitPriceKz, 6000);
  assert.equal(result.lines[1]?.quantity, 2);
  assert.equal(result.lines[1]?.unitPriceKz, 7500);
  assert.equal(result.totalKz, 27000);

  const wa = formatWhatsappOrderMessage({
    restaurantName: 'Sabores de Benguela',
    orderNumber: 'FM-01',
    customerName: 'Edvânio',
    fulfillmentType: 'MESA',
    tableLabel: 'Mesa 04',
    items: result.lines,
    totalKz: result.totalKz,
  });
  assert.ok(wa.includes('Mesa: Mesa 04'));
  assert.ok(wa.includes('_Garoupa_'));
});

test('evaluateLoyaltyProgress computes stamps, percentage, and reward readiness', () => {
  const partial = evaluateLoyaltyProgress({
    enabled: true,
    stampsCount: 5,
    targetOrders: 8,
    rewardText: 'Sumo ou sobremesa grátis',
  });
  assert.equal(partial.remainingOrders, 3);
  assert.equal(partial.rewardReady, false);
  assert.equal(partial.progressPercent, 63);

  const ready = evaluateLoyaltyProgress({
    enabled: true,
    stampsCount: 8,
    targetOrders: 8,
  });
  assert.equal(ready.remainingOrders, 0);
  assert.equal(ready.rewardReady, true);
  assert.equal(ready.progressPercent, 100);
});

test('isSponsorActive checks boolean flag and expiration timestamp', () => {
  const now = new Date('2026-11-22T12:00:00Z');
  assert.equal(isSponsorActive(false, '2026-12-01T00:00:00Z', now), false);
  assert.equal(isSponsorActive(true, null, now), true);
  assert.equal(isSponsorActive(true, '2026-12-01T00:00:00Z', now), true);
  assert.equal(isSponsorActive(true, '2026-11-20T00:00:00Z', now), false);
});

test('computeRestaurantAnalytics excludes CANCELLED orders and formats WhatsApp closing report', () => {
  const now = new Date('2026-11-22T15:00:00Z');
  const summary = computeRestaurantAnalytics(
    [
      {
        id: 'o1',
        status: 'COMPLETED',
        fulfillmentType: 'MESA',
        totalKz: 12000,
        createdAt: '2026-11-22T12:15:00Z',
        items: [
          { productName: 'Mufete', quantity: 2, subtotalKz: 10000 },
          { productName: 'Sumo de Múcua', quantity: 2, subtotalKz: 2000 },
        ],
      },
      {
        id: 'o2',
        status: 'PREPARING',
        fulfillmentType: 'ENTREGA',
        totalKz: 8000,
        createdAt: '2026-11-22T12:45:00Z',
        items: [{ productName: 'Calulu', quantity: 1, subtotalKz: 8000 }],
      },
      {
        id: 'o3',
        status: 'CANCELLED',
        fulfillmentType: 'ENTREGA',
        totalKz: 50000,
        createdAt: '2026-11-22T13:00:00Z',
        items: [{ productName: 'Lagosta', quantity: 2, subtotalKz: 50000 }],
      },
      {
        id: 'o4',
        status: 'COMPLETED',
        fulfillmentType: 'RETIRADA',
        totalKz: 5000,
        createdAt: '2026-11-18T19:10:00Z',
        items: [{ productName: 'Mufete', quantity: 1, subtotalKz: 5000 }],
      },
    ],
    30,
    now,
  );

  assert.equal(summary.todayOrdersCount, 2);
  assert.equal(summary.todayRevenueKz, 20000);
  assert.equal(summary.periodOrdersCount, 3);
  assert.equal(summary.periodRevenueKz, 25000);
  assert.equal(summary.cancelledOrdersCount, 1);
  assert.equal(summary.peakHourLabel, '12:00–13:00');
  assert.equal(summary.topProducts[0]?.productName, 'Mufete');
  assert.equal(summary.topProducts[0]?.quantity, 3);

  const report = formatDailyClosingWhatsappReport({
    restaurantName: 'Sabores de Benguela',
    dateLabel: '22/11/2026',
    analytics: summary,
  });
  assert.ok(report.includes('*Fecho do Dia — Sabores de Benguela*'));
  assert.ok(report.includes('20 000 Kz'));
  assert.ok(report.includes('3x Mufete'));
});
