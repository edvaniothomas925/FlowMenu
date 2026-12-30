import test from 'node:test';
import assert from 'node:assert/strict';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import {
  deriveJwtSecretFromEnv,
  getJwtSecret,
  getPilotBillingInfo,
  parseServerEnv,
  resolveAllowedOrigins,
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

  const withLegacyViteAlias = parseServerEnv({
    VITE_GOOGLE_CLIENT_ID: '9876543210-xyz.apps.googleusercontent.com',
  });
  assert.equal(withLegacyViteAlias.googleAuthConfigured, false);
  assert.equal(withLegacyViteAlias.googleClientId, null);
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

  // An explicit true must never override the production deny.
  const forcedProdDemo = parseServerEnv({
    NODE_ENV: 'production',
    VERCEL_ENV: 'production',
    ENABLE_DEMO_ACCOUNTS: 'true',
  });
  assert.equal(forcedProdDemo.demoAccountsEnabled, false);

  const previewEnv = parseServerEnv({
    NODE_ENV: 'production',
    VERCEL_ENV: 'preview',
    ENABLE_DEMO_ACCOUNTS: 'true',
  });
  assert.equal(previewEnv.demoAccountsEnabled, true);
  assert.equal(previewEnv.allowDevOrigins, false);

  const disabledPreviewEnv = parseServerEnv({
    NODE_ENV: 'production',
    VERCEL_ENV: 'preview',
    ENABLE_DEMO_ACCOUNTS: 'false',
  });
  assert.equal(disabledPreviewEnv.demoAccountsEnabled, false);
});

test('parseServerEnv and resolveAllowedOrigins ignore ephemeral VERCEL_URL/VERCEL_BRANCH_URL in Preview when fixed Staging APP_URL is configured', () => {
  const stagingEnv = {
    NODE_ENV: 'production',
    VERCEL_ENV: 'preview',
    APP_URL: 'https://staging.flowmenu.ao/',
    VERCEL_URL: 'flowmenu-git-feature-abc.vercel.app',
    VERCEL_BRANCH_URL: 'flowmenu-git-staging-xyz.vercel.app',
    GOOGLE_OAUTH_REDIRECT_URI: 'https://staging.flowmenu.ao/api/auth/google/callback',
  };

  const parsed = parseServerEnv(stagingEnv);
  const allowed = resolveAllowedOrigins(stagingEnv, parsed);

  assert.equal(parsed.allowDevOrigins, false);
  assert.deepEqual(allowed, ['https://staging.flowmenu.ao']);
  assert.ok(!allowed.includes('https://flowmenu-git-feature-abc.vercel.app'));
  assert.ok(!allowed.includes('https://flowmenu-git-staging-xyz.vercel.app'));
});

test('evaluateMigrationExecutionPolicy and shouldSyncDatabase fail-closed in Preview, disallow db push fallback, and reject env conflicts', async () => {
  const {
    evaluateMigrationExecutionPolicy,
    shouldSyncDatabase,
    sanitizeDatabaseDiagnostics,
  } = await import('../../../scripts/vercel-db-sync.mjs');

  // 1. Preview is always blocked even if explicit migrate or legacy bypass vars are passed
  const previewPolicy = evaluateMigrationExecutionPolicy(
    {
      VERCEL_ENV: 'preview',
      VERCEL_GIT_COMMIT_REF: 'qa/client-simulation',
      FLOWMENU_TARGET_ENV: 'staging',
      ALLOW_EXPLICIT_DB_MIGRATE: 'true',
    },
    { controlledCli: true },
  );
  assert.equal(previewPolicy.allowed, false);
  assert.equal(previewPolicy.abort, false);
  assert.equal(
    shouldSyncDatabase({
      VERCEL_ENV: 'preview',
      ALLOW_EXPLICIT_DB_MIGRATE: 'true',
      FLOWMENU_TARGET_ENV: 'staging',
    }),
    false,
  );

  // 2. ALLOW_DB_PUSH_FALLBACK=true must hard-abort
  const dbPushPolicy = evaluateMigrationExecutionPolicy(
    {
      ALLOW_DB_PUSH_FALLBACK: 'true',
      FLOWMENU_TARGET_ENV: 'staging',
    },
    { controlledCli: true },
  );
  assert.equal(dbPushPolicy.allowed, false);
  assert.equal(dbPushPolicy.abort, true);

  // 3. Build-time sync is disabled by default unless ALLOW_EXPLICIT_DB_MIGRATE=true
  assert.equal(
    shouldSyncDatabase({
      NODE_ENV: 'production',
      VERCEL_ENV: 'production',
      FLOWMENU_TARGET_ENV: 'production',
    }),
    false,
  );

  // 4. Controlled CLI without FLOWMENU_TARGET_ENV aborts
  const missingTarget = evaluateMigrationExecutionPolicy({}, { controlledCli: true });
  assert.equal(missingTarget.allowed, false);
  assert.equal(missingTarget.abort, true);

  // 5. Conflict between VERCEL_ENV=production and FLOWMENU_TARGET_ENV=staging aborts
  const conflictPolicy = evaluateMigrationExecutionPolicy(
    {
      VERCEL_ENV: 'production',
      FLOWMENU_TARGET_ENV: 'staging',
    },
    { controlledCli: true },
  );
  assert.equal(conflictPolicy.allowed, false);
  assert.equal(conflictPolicy.abort, true);

  // 6. Explicit controlled staging migration outside Preview succeeds policy check
  const stagingOk = evaluateMigrationExecutionPolicy(
    {
      FLOWMENU_TARGET_ENV: 'staging',
    },
    { controlledCli: true },
  );
  assert.equal(stagingOk.allowed, true);
  assert.equal(stagingOk.abort, false);
  assert.equal(stagingOk.targetEnv, 'staging');

  // 7. Diagnostics never leak connection strings or tokens
  const sanitized = sanitizeDatabaseDiagnostics(
    'Error connecting to postgresql://neondb_owner:supersecret@ep-prod-123.eu-west-2.aws.neon.tech/flowmenu?sslmode=require token=abc123',
  );
  assert.ok(!sanitized.includes('supersecret'));
  assert.ok(!sanitized.includes('ep-prod-123'));
  assert.ok(!sanitized.includes('abc123'));
  assert.ok(sanitized.includes('postgresql://[REDACTED]'));
});

test('verifyDatabaseTargetIdentity enforces endpoint/db match, split-brain check, production guard, and Neon API branch verification', async () => {
  const { verifyDatabaseTargetIdentity, verifyNeonBranchViaApi, parsePgTargetMetadata } =
    await import('../../../scripts/vercel-db-sync.mjs');

  const stagingDbPooler =
    'postgresql://neondb_owner:secret1@ep-staging-999-pooler.eu-west-2.aws.neon.tech/flowmenu_staging?sslmode=require';
  const stagingDbDirect =
    'postgresql://neondb_owner:secret1@ep-staging-999.eu-west-2.aws.neon.tech/flowmenu_staging?sslmode=require';
  const prodDbDirect =
    'postgresql://neondb_owner:secret2@ep-prod-111.eu-west-2.aws.neon.tech/flowmenu_staging?sslmode=require';

  // Split-brain between DATABASE_URL and DIRECT_URL must fail
  await assert.rejects(
    () =>
      verifyDatabaseTargetIdentity(
        {
          FLOWMENU_TARGET_ENV: 'staging',
          DATABASE_URL: stagingDbPooler,
          DIRECT_URL: prodDbDirect,
          EXPECTED_NEON_HOST: 'ep-staging-999.eu-west-2.aws.neon.tech',
          EXPECTED_DB_NAME: 'flowmenu_staging',
        },
        {
          skipNeonApi: true,
          probeDatabaseIdentity: async () => ({ dbName: 'flowmenu_staging', envMarker: 'staging' }),
        },
      ),
    /Split-brain/,
  );

  // Remote URL without sslmode=require must fail
  await assert.rejects(
    () =>
      verifyDatabaseTargetIdentity(
        {
          FLOWMENU_TARGET_ENV: 'staging',
          DATABASE_URL: 'postgresql://u:p@ep-staging-999.eu-west-2.aws.neon.tech/flowmenu_staging',
          DIRECT_URL: 'postgresql://u:p@ep-staging-999.eu-west-2.aws.neon.tech/flowmenu_staging',
          EXPECTED_NEON_HOST: 'ep-staging-999.eu-west-2.aws.neon.tech',
          EXPECTED_DB_NAME: 'flowmenu_staging',
        },
        {
          skipNeonApi: true,
          probeDatabaseIdentity: async () => ({ dbName: 'flowmenu_staging', envMarker: 'staging' }),
        },
      ),
    /sslmode=require/,
  );

  // Staging targeting PRODUCTION_NEON_HOST must hard-fail
  await assert.rejects(
    () =>
      verifyDatabaseTargetIdentity(
        {
          FLOWMENU_TARGET_ENV: 'staging',
          DATABASE_URL: prodDbDirect,
          DIRECT_URL: prodDbDirect,
          EXPECTED_NEON_HOST: 'ep-prod-111.eu-west-2.aws.neon.tech',
          EXPECTED_DB_NAME: 'flowmenu_staging',
          PRODUCTION_NEON_HOST: 'ep-prod-111.eu-west-2.aws.neon.tech',
        },
        {
          skipNeonApi: true,
          probeDatabaseIdentity: async () => ({ dbName: 'flowmenu_staging', envMarker: 'staging' }),
        },
      ),
    /BLOQUEIO CRÍTICO/,
  );

  // SQL envMarker=production when targeting staging must hard-fail
  await assert.rejects(
    () =>
      verifyDatabaseTargetIdentity(
        {
          FLOWMENU_TARGET_ENV: 'staging',
          DATABASE_URL: stagingDbPooler,
          DIRECT_URL: stagingDbDirect,
          EXPECTED_NEON_HOST: 'ep-staging-999.eu-west-2.aws.neon.tech',
          EXPECTED_DB_NAME: 'flowmenu_staging',
          PRODUCTION_NEON_HOST: 'ep-prod-111.eu-west-2.aws.neon.tech',
        },
        {
          skipNeonApi: true,
          probeDatabaseIdentity: async () => ({
            dbName: 'flowmenu_staging',
            envMarker: 'production',
          }),
        },
      ),
    /marcada internamente como "production"/,
  );

  // Valid matching pooler + direct endpoint passes
  const verified = await verifyDatabaseTargetIdentity(
    {
      FLOWMENU_TARGET_ENV: 'staging',
      DATABASE_URL: stagingDbPooler,
      DIRECT_URL: stagingDbDirect,
      EXPECTED_NEON_HOST: 'ep-staging-999.eu-west-2.aws.neon.tech',
      EXPECTED_DB_NAME: 'flowmenu_staging',
      PRODUCTION_NEON_HOST: 'ep-prod-111.eu-west-2.aws.neon.tech',
    },
    {
      skipNeonApi: true,
      probeDatabaseIdentity: async () => ({ dbName: 'flowmenu_staging', envMarker: 'staging' }),
    },
  );
  assert.equal(verified.verified, true);
  assert.equal(verified.databaseNameMatched, true);
  assert.equal(verified.endpointMatched, true);

  // Neon API branch verification rejects default/main branch when targeting staging
  const originalFetch = globalThis.fetch;
  const directMeta = parsePgTargetMetadata(stagingDbDirect);
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        branches: [{ id: 'br-main', name: 'staging', default: true }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )) as typeof fetch;

  try {
    await assert.rejects(
      () =>
        verifyNeonBranchViaApi(
          {
            NEON_API_KEY: 'neon-test-key',
            NEON_PROJECT_ID: 'proj-123',
            EXPECTED_NEON_BRANCH_NAME: 'staging',
            FLOWMENU_TARGET_ENV: 'staging',
          },
          directMeta,
        ),
      /branch default\/principal/,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});




