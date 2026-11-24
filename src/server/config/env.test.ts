import test from 'node:test';
import assert from 'node:assert/strict';
import { getPilotBillingInfo, parseServerEnv } from './env.ts';

test('parseServerEnv flags missing DATABASE_URL without throwing', () => {
  const config = parseServerEnv({
    NODE_ENV: 'development',
    PORT: '3000',
  });

  assert.equal(config.port, 3000);
  assert.equal(config.databaseConfigured, false);
  assert.equal(config.databaseUrl, null);
  assert.match(config.databaseValidationMessage ?? '', /DATABASE_URL/);
});

test('parseServerEnv rejects placeholder DATABASE_URL from .env.example', () => {
  const config = parseServerEnv({
    DATABASE_URL: 'postgresql://USER:PASSWORD@HOST-pooler.region.aws.neon.tech/flowmenu?sslmode=require',
  });

  assert.equal(config.databaseConfigured, false);
  assert.match(config.databaseValidationMessage ?? '', /exemplo/);
});

test('parseServerEnv accepts valid Neon PostgreSQL URL', () => {
  const config = parseServerEnv({
    NODE_ENV: 'production',
    PORT: '4000',
    APP_URL: 'https://flowmenu.vercel.app',
    DATABASE_URL: 'postgresql://neondb_owner:secret@ep-demo.eu-west-2.aws.neon.tech/flowmenu?sslmode=require',
  });

  assert.equal(config.nodeEnv, 'production');
  assert.equal(config.port, 4000);
  assert.equal(config.databaseConfigured, true);
  assert.equal(config.databaseValidationMessage, null);
});

test('getPilotBillingInfo returns configured=false when FlowBusiness payment env vars are absent', () => {
  const info = getPilotBillingInfo({});
  assert.equal(info.configured, false);
  assert.equal(info.iban, null);
  assert.equal(info.multicaixaPhone, null);
});

test('getPilotBillingInfo exposes configured payment coordinates cleanly', () => {
  const info = getPilotBillingInfo({
    FLOWBUSINESS_PAYMENT_BANK: 'BAI',
    FLOWBUSINESS_PAYMENT_IBAN: 'AO06 0040 0000 1234 5678 9012 3',
    FLOWBUSINESS_PAYMENT_HOLDER: 'FlowBusiness Lda',
    FLOWBUSINESS_MULTICAIXA_PHONE: '923000000',
    FLOWBUSINESS_SUPPORT_WHATSAPP: '244923000000',
  });

  assert.equal(info.configured, true);
  assert.equal(info.bankName, 'BAI');
  assert.equal(info.accountHolder, 'FlowBusiness Lda');
  assert.equal(info.multicaixaPhone, '923000000');
  assert.equal(info.supportWhatsapp, '244923000000');
});

test('parseServerEnv detects Vercel production and preview origins automatically', () => {
  const config = parseServerEnv({
    NODE_ENV: 'production',
    VERCEL_PROJECT_PRODUCTION_URL: 'flowmenu-ao.vercel.app',
    VERCEL_URL: 'flowmenu-ao-git-main.vercel.app',
  });

  assert.equal(config.appUrl, 'https://flowmenu-ao.vercel.app');
  assert.ok(config.corsOrigin.includes('https://flowmenu-ao.vercel.app'));
  assert.ok(config.corsOrigin.includes('https://flowmenu-ao-git-main.vercel.app'));
});

test('resolveSyncDatabaseUrl prefers DIRECT_URL and rejects empty or placeholder strings', async () => {
  const { resolveSyncDatabaseUrl } = await import('../../../scripts/vercel-db-sync.mjs');

  assert.equal(resolveSyncDatabaseUrl({}), null);
  assert.equal(
    resolveSyncDatabaseUrl({
      DATABASE_URL: 'postgresql://USER:PASSWORD@HOST-pooler.region.aws.neon.tech/flowmenu?sslmode=require',
    }),
    null,
  );
  assert.equal(
    resolveSyncDatabaseUrl({
      DATABASE_URL: 'postgresql://user:pass@ep-pooler.neon.tech/flowmenu?sslmode=require',
      DIRECT_URL: 'postgresql://user:pass@ep-direct.neon.tech/flowmenu?sslmode=require',
    }),
    'postgresql://user:pass@ep-direct.neon.tech/flowmenu?sslmode=require',
  );
});


