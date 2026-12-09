import test from 'node:test';
import assert from 'node:assert/strict';
import type { PrismaClient } from '@prisma/client';
import {
  deriveJwtSecretFromEnv,
  getJwtSecret,
  getPilotBillingInfo,
  parseServerEnv,
  resolveJwtSecret,
} from './env.ts';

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

test('deriveJwtSecretFromEnv stretches short secrets deterministically and preserves strong secrets', () => {
  assert.equal(deriveJwtSecretFromEnv(undefined), null);
  assert.equal(deriveJwtSecretFromEnv('   '), null);

  const shortA = deriveJwtSecretFromEnv('minha-chave');
  const shortB = deriveJwtSecretFromEnv('minha-chave');
  const shortC = deriveJwtSecretFromEnv('outra-chave');

  assert.ok(shortA && shortA.length === 64);
  assert.equal(shortA, shortB);
  assert.notEqual(shortA, shortC);

  const strong = 'super-strong-jwt-secret-with-more-than-16-chars';
  assert.equal(deriveJwtSecretFromEnv(`  ${strong}  `), strong);
});

test('resolveJwtSecret shares persisted DB key across cold instances and auto-heals missing table', async () => {
  const prevJwtSecret = process.env.JWT_SECRET;
  const prevDbUrl = process.env.DATABASE_URL;
  delete process.env.JWT_SECRET;
  process.env.DATABASE_URL =
    'postgresql://user:pass@ep-demo.eu-west-2.aws.neon.tech/flowmenu?sslmode=require';
  globalThis._flowmenuJwtSecret = undefined;
  globalThis._flowmenuJwtSecretPromise = undefined;

  let tableCreated = false;
  const store = new Map<string, string>();

  const mockPrisma = {
    $executeRaw: async (_strings: TemplateStringsArray, key: string, value: string) => {
      if (!tableCreated) {
        throw new Error('relation "system_configs" does not exist');
      }
      if (!store.has(key)) {
        store.set(key, value);
      }
      return 1;
    },
    $executeRawUnsafe: async (sql: string) => {
      if (sql.includes('CREATE TABLE IF NOT EXISTS "system_configs"')) {
        tableCreated = true;
      }
      return 0;
    },
    $queryRaw: async (_strings: TemplateStringsArray, key: string) => {
      const value = store.get(key);
      return value ? [{ value }] : [];
    },
  } as unknown as PrismaClient;

  try {
    const secretInstanceA = await resolveJwtSecret(mockPrisma);
    assert.equal(tableCreated, true);
    assert.ok(secretInstanceA.length >= 32);

    // Simulate a second serverless container with empty in-memory cache
    globalThis._flowmenuJwtSecret = undefined;
    globalThis._flowmenuJwtSecretPromise = undefined;

    const secretInstanceB = await resolveJwtSecret(mockPrisma);
    assert.equal(secretInstanceB, secretInstanceA);
  } finally {
    globalThis._flowmenuJwtSecret = undefined;
    globalThis._flowmenuJwtSecretPromise = undefined;
    if (prevJwtSecret !== undefined) process.env.JWT_SECRET = prevJwtSecret;
    else delete process.env.JWT_SECRET;
    if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
    else delete process.env.DATABASE_URL;
  }
});

test('parseServerEnv enables Google auth with GOOGLE_CLIENT_ID only (no secret required)', () => {
  const withoutId = parseServerEnv({});
  assert.equal(withoutId.googleAuthConfigured, false);
  assert.equal(withoutId.googleClientId, null);

  const withClientIdOnly = parseServerEnv({
    GOOGLE_CLIENT_ID: '1234567890-abc.apps.googleusercontent.com',
  });
  assert.equal(withClientIdOnly.googleAuthConfigured, true);
  assert.equal(withClientIdOnly.googleClientId, '1234567890-abc.apps.googleusercontent.com');

  const withViteFallback = parseServerEnv({
    VITE_GOOGLE_CLIENT_ID: '9876543210-xyz.apps.googleusercontent.com',
  });
  assert.equal(withViteFallback.googleAuthConfigured, true);
  assert.equal(withViteFallback.googleClientId, '9876543210-xyz.apps.googleusercontent.com');
});

test('getJwtSecret enforces >= 32 char secret in production and disables demo accounts by default on prod', () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevJwtSecret = process.env.JWT_SECRET;

  try {
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = 'short-secret';
    assert.throws(() => getJwtSecret(), /32 caracteres/);

    delete process.env.JWT_SECRET;
    assert.throws(() => getJwtSecret(), /obrigatório em produção/);

    process.env.JWT_SECRET = 'a'.repeat(32);
    assert.equal(getJwtSecret(), 'a'.repeat(32));
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevJwtSecret;
  }

  const prodEnv = parseServerEnv({
    NODE_ENV: 'production',
    VERCEL_ENV: 'production',
  });
  assert.equal(prodEnv.demoAccountsEnabled, false);

  const previewEnv = parseServerEnv({
    NODE_ENV: 'production',
    VERCEL_ENV: 'preview',
  });
  assert.equal(previewEnv.demoAccountsEnabled, true);
});



