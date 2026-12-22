import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COMMERCIAL_PLANS,
  PHASE1_MODELS,
  evaluateSystemStatus,
  formatKz,
  formatLatencyMs,
  getCommercialPlanSpec,
  summarizePaymentsKz,
} from './health.ts';

test('evaluateSystemStatus handles unconfigured database clearly', () => {
  const result = evaluateSystemStatus({
    configured: false,
    state: 'unconfigured',
    latencyMs: null,
    schemaReady: false,
    tableCount: 0,
    message: 'DATABASE_URL não definida.',
  });

  assert.equal(result.overallReady, false);
  assert.match(result.headline, /por configurar/);
  assert.match(result.nextAction, /npm run db:migrate/);
  assert.doesNotMatch(result.nextAction, /db:push/);
});

test('evaluateSystemStatus requires schema tables before marking overallReady', () => {
  const pendingSchema = evaluateSystemStatus({
    configured: true,
    state: 'connected',
    latencyMs: 18,
    schemaReady: false,
    tableCount: 0,
    message: 'Ligado, mas sem tabelas.',
  });
  assert.equal(pendingSchema.overallReady, false);
  assert.match(pendingSchema.nextAction, /npm run db:migrate/);
  assert.match(pendingSchema.nextAction, /28 modelos/);
  assert.doesNotMatch(pendingSchema.nextAction, /db:push/);

  const ready = evaluateSystemStatus({
    configured: true,
    state: 'connected',
    latencyMs: 14,
    schemaReady: true,
    tableCount: 28,
    expectedTableCount: 28,
    message: 'PostgreSQL e Prisma sincronizados.',
  });
  assert.equal(ready.overallReady, true);
});

test('formatKz formats Angolan Kwanza amounts without decimals', () => {
  assert.equal(formatKz(15000).replace(/\u00a0/g, ' '), '15 000 Kz');
  assert.equal(formatKz(3000).replace(/\u00a0/g, ' '), '3 000 Kz');
  assert.equal(formatKz(Number.NaN), '0 Kz');
});

test('formatLatencyMs handles null and numeric latencies', () => {
  assert.equal(formatLatencyMs(null), '—');
  assert.equal(formatLatencyMs(-5), '—');
  assert.equal(formatLatencyMs(23.6), '24 ms');
});

test('Phase 1 schema catalog includes all 12 FlowMenu models and 3 commercial plans', () => {
  assert.equal(PHASE1_MODELS.length, 12);
  assert.equal(COMMERCIAL_PLANS.length, 3);
  assert.equal(COMMERCIAL_PLANS[0].setupFeeKz, 15000);
  assert.equal(COMMERCIAL_PLANS[1].monthlyFeeKz, 5000);
  assert.equal(COMMERCIAL_PLANS[2].monthlyFeeKz, 10000);
});

test('getCommercialPlanSpec and summarizePaymentsKz compute accurate commercial amounts', () => {
  assert.equal(getCommercialPlanSpec('START').setupFeeKz, 15000);
  assert.equal(getCommercialPlanSpec('PRO').monthlyFeeKz, 5000);
  assert.equal(getCommercialPlanSpec('PREMIUM').setupFeeKz, 50000);
  assert.equal(
    summarizePaymentsKz([{ amountKz: 15000 }, { amountKz: 3000 }, { amountKz: -500 }, { amountKz: Number.NaN }]),
    18000,
  );
});
