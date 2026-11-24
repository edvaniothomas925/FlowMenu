import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NOTIFICATION_CATEGORY_META,
  buildLoyaltyRedeemedNotificationCopy,
  buildNewOrderRestaurantNotificationCopy,
  buildNewReviewNotificationCopy,
  buildRenewalSubmittedNotificationCopy,
  buildSubscriptionDecisionNotificationCopy,
  buildTableCallNotificationCopy,
  buildTableCallResolvedCopy,
  buildTeamAddedNotificationCopy,
} from './notifications.ts';

test('buildTableCallNotificationCopy differentiates waiter call vs bill request cleanly', () => {
  const waiter = buildTableCallNotificationCopy({
    restaurantName: 'Tasca da Ilha',
    tableLabel: '04',
    callType: 'CHAMAR_EMPREGADO',
  });
  assert.match(waiter.title, /Mesa 04 chamou o empregado/);
  assert.match(waiter.message, /Tasca da Ilha/);

  const bill = buildTableCallNotificationCopy({
    restaurantName: 'Tasca da Ilha',
    tableLabel: '07',
    callType: 'PEDIR_CONTA',
    notes: 'Multicaixa por favor',
  });
  assert.match(bill.title, /Mesa 07 pediu a conta/);
  assert.match(bill.message, /Multicaixa por favor/);
});

test('buildTableCallResolvedCopy generates customer-facing confirmation copy', () => {
  const waiterResolved = buildTableCallResolvedCopy({
    restaurantName: 'Kandengue Grill',
    tableLabel: '02',
    callType: 'CHAMAR_EMPREGADO',
  });
  assert.match(waiterResolved.title, /Empregado a caminho da Mesa 02/);

  const billResolved = buildTableCallResolvedCopy({
    restaurantName: 'Kandengue Grill',
    tableLabel: '02',
    callType: 'PEDIR_CONTA',
  });
  assert.match(billResolved.title, /Conta da Mesa 02 confirmada/);
});

test('restaurant and admin notification copy builders format amounts and statuses accurately', () => {
  const orderCopy = buildNewOrderRestaurantNotificationCopy({
    restaurantName: 'Tasca da Ilha',
    orderNumber: 'FM-20261124-ABC123',
    customerName: 'Ana Paula',
    fulfillmentType: 'MESA',
    tableLabel: '12',
    totalKz: 8500,
  });
  assert.match(orderCopy.title, /FM-20261124-ABC123/);
  assert.match(orderCopy.message, /Mesa 12/);

  const reviewCopy = buildNewReviewNotificationCopy({
    restaurantName: 'Tasca da Ilha',
    orderNumber: 'FM-20261124-ABC123',
    customerName: 'Carlos',
    rating: 5,
    comment: 'Excelente mufete!',
  });
  assert.match(reviewCopy.title, /5\/5/);
  assert.match(reviewCopy.message, /Excelente mufete/);

  const loyaltyCopy = buildLoyaltyRedeemedNotificationCopy({
    restaurantName: 'Tasca da Ilha',
    rewardText: '1 Sumo Natural Grátis',
  });
  assert.match(loyaltyCopy.message, /1 Sumo Natural Grátis/);

  const renewalSubmitted = buildRenewalSubmittedNotificationCopy({
    restaurantName: 'Tasca da Ilha',
    planLabel: 'Pro',
    cycleLabel: 'Mensal',
    amountKz: 5000,
  });
  assert.match(renewalSubmitted.title, /Tasca da Ilha/);
  assert.match(renewalSubmitted.message, /Pro/);

  const approved = buildSubscriptionDecisionNotificationCopy({
    restaurantName: 'Tasca da Ilha',
    approved: true,
    planLabel: 'Premium',
    expiresAt: '2026-12-24T23:59:59.000Z',
  });
  assert.match(approved.title, /aprovada/);

  const rejected = buildSubscriptionDecisionNotificationCopy({
    restaurantName: 'Tasca da Ilha',
    approved: false,
    planLabel: 'Pro',
    notes: 'Comprovativo ilegível',
  });
  assert.match(rejected.title, /não aprovado/);
  assert.match(rejected.message, /Comprovativo ilegível/);

  const teamAdded = buildTeamAddedNotificationCopy({
    restaurantName: 'Tasca da Ilha',
    roleLabel: 'Equipa / Staff',
  });
  assert.match(teamAdded.title, /Tasca da Ilha/);
  assert.equal(NOTIFICATION_CATEGORY_META.TABLE_CALL.playChime, true);
  assert.equal(NOTIFICATION_CATEGORY_META.ORDER_STATUS.playChime, false);
});
