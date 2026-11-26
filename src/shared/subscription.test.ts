import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRenewalRequestMessage,
  computeRenewedExpirationDate,
  evaluateSubscriptionAccess,
  parseExpirationDateInput,
} from './subscription.ts';

test('parseExpirationDateInput treats date-only string as end-of-day UTC', () => {
  const parsed = parseExpirationDateInput('2026-11-22');
  assert.ok(parsed);
  assert.equal(parsed.toISOString(), '2026-11-22T23:59:59.999Z');
  assert.equal(parseExpirationDateInput(''), null);
  assert.equal(parseExpirationDateInput(null), null);
});

test('evaluateSubscriptionAccess marks expired ACTIVE subscription as SUSPENDED with renewal prompt', () => {
  const now = new Date('2026-11-22T12:00:00.000Z');
  const result = evaluateSubscriptionAccess({
    restaurantStatus: 'ACTIVE',
    subscription: {
      id: 'sub-1',
      plan: 'PRO',
      status: 'ACTIVE',
      monthlyFeeKz: 5000,
      startsAt: '2026-10-20T00:00:00.000Z',
      expiresAt: '2026-11-20T23:59:59.999Z',
    },
    now,
  });

  assert.equal(result.warningLevel, 'SUSPENDED');
  assert.equal(result.isSuspended, true);
  assert.equal(result.isExpired, true);
  assert.equal(result.needsRenewal, true);
  assert.equal(result.suspensionReason, 'EXPIRED');
  assert.equal(result.daysOverdue, 1);
  assert.match(result.headline ?? '', /suspensa.*expirada/i);
  assert.match(result.message ?? '', /20\/11\/2026/);
  assert.match(result.message ?? '', /5 000 Kz/);
});

test('evaluateSubscriptionAccess warns when subscription expires within 5 days', () => {
  const now = new Date('2026-11-22T12:00:00.000Z');
  const result = evaluateSubscriptionAccess({
    restaurantStatus: 'ACTIVE',
    subscription: {
      id: 'sub-2',
      plan: 'START',
      status: 'ACTIVE',
      monthlyFeeKz: 3000,
      startsAt: '2026-10-25T00:00:00.000Z',
      expiresAt: '2026-11-25T23:59:59.999Z',
    },
    now,
  });

  assert.equal(result.warningLevel, 'EXPIRING_SOON');
  assert.equal(result.isSuspended, false);
  assert.equal(result.isExpired, false);
  assert.equal(result.isExpiringSoon, true);
  assert.equal(result.needsRenewal, true);
  assert.equal(result.daysUntilExpiration, 4);
});

test('evaluateSubscriptionAccess handles PAST_DUE and healthy ACTIVE subscriptions accurately', () => {
  const now = new Date('2026-11-22T12:00:00.000Z');

  const pastDue = evaluateSubscriptionAccess({
    restaurantStatus: 'ACTIVE',
    subscription: {
      id: 'sub-3',
      plan: 'PREMIUM',
      status: 'PAST_DUE',
      monthlyFeeKz: 10000,
      startsAt: '2026-10-22T00:00:00.000Z',
      expiresAt: '2026-11-30T23:59:59.999Z',
    },
    now,
  });
  assert.equal(pastDue.warningLevel, 'PAST_DUE');
  assert.equal(pastDue.isSuspended, false);
  assert.equal(pastDue.needsRenewal, true);

  const healthy = evaluateSubscriptionAccess({
    restaurantStatus: 'ACTIVE',
    subscription: {
      id: 'sub-4',
      plan: 'PRO',
      status: 'ACTIVE',
      monthlyFeeKz: 5000,
      startsAt: '2026-11-01T00:00:00.000Z',
      expiresAt: '2026-12-20T23:59:59.999Z',
    },
    now,
  });
  assert.equal(healthy.warningLevel, 'NONE');
  assert.equal(healthy.isSuspended, false);
  assert.equal(healthy.needsRenewal, false);
});

test('evaluateSubscriptionAccess allows new restaurants without subscription unless manually suspended', () => {
  const newDraft = evaluateSubscriptionAccess({
    restaurantStatus: 'DRAFT',
    subscription: null,
  });
  assert.equal(newDraft.warningLevel, 'NONE');
  assert.equal(newDraft.isSuspended, false);

  const manualSuspended = evaluateSubscriptionAccess({
    restaurantStatus: 'SUSPENDED',
    subscription: null,
  });
  assert.equal(manualSuspended.warningLevel, 'SUSPENDED');
  assert.equal(manualSuspended.isSuspended, true);
  assert.equal(manualSuspended.suspensionReason, 'MANUAL_SUSPENSION');
});

test('computeRenewedExpirationDate extends from future expiration or now by 30 days', () => {
  const now = new Date('2026-11-22T12:00:00.000Z');

  const fromExpired = computeRenewedExpirationDate('2026-11-10T23:59:59.999Z', now, 30);
  assert.equal(fromExpired.toISOString(), '2026-12-22T23:59:59.999Z');

  const fromFuture = computeRenewedExpirationDate('2026-12-01T23:59:59.999Z', now, 30);
  assert.equal(fromFuture.toISOString(), '2026-12-31T23:59:59.999Z');
});

test('buildRenewalRequestMessage includes restaurant, slug, plan, and Kz amount', () => {
  const msg = buildRenewalRequestMessage({
    restaurantName: 'Sabores de Benguela',
    restaurantSlug: 'sabores-de-benguela',
    plan: 'PRO',
    monthlyFeeKz: 5000,
    expiresAt: '2026-11-20T23:59:59.999Z',
  });

  assert.match(msg, /Sabores de Benguela/);
  assert.match(msg, /\/menu\/sabores-de-benguela/);
  assert.match(msg, /Pro/);
  assert.match(msg, /5 000 Kz/);
  assert.match(msg, /20\/11\/2026/);

  const quarterlyMsg = buildRenewalRequestMessage({
    restaurantName: 'Sabores de Benguela',
    restaurantSlug: 'sabores-de-benguela',
    plan: 'PRO',
    monthlyFeeKz: 5000,
    expiresAt: null,
    cycleLabel: 'Trimestral (90 + 15 dias bónus)',
    totalAmountKz: 15000,
  });
  assert.match(quarterlyMsg, /Trimestral/);
  assert.match(quarterlyMsg, /15 000 Kz/);
});
