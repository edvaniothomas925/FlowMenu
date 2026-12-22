import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDatabaseAdapter,
  disconnectPrismaClient,
  enhancePostgresUrlForPool,
  isNeonDatabaseUrl,
  isTransientConnectionClosedError,
  resolvePoolParameters,
  summarizePrismaEventMessage,
} from './prisma.ts';
import type { PrismaClient } from '../../generated/prisma/client.ts';

test('isTransientConnectionClosedError detects Neon idle socket closure, WebSocket drop, and Prisma codes', () => {
  assert.equal(
    isTransientConnectionClosedError(
      'Error in PostgreSQL connection: Error { kind: Closed, cause: None }',
    ),
    true,
  );
  assert.equal(
    isTransientConnectionClosedError('WebSocket is not open: readyState 3 (CLOSED)'),
    true,
  );
  assert.equal(
    isTransientConnectionClosedError('Connection terminated unexpectedly'),
    true,
  );
  assert.equal(
    isTransientConnectionClosedError({
      code: 'P1017',
      message: 'Server has closed the connection.',
    }),
    true,
  );
  assert.equal(
    isTransientConnectionClosedError({
      code: 'P1001',
      message: 'Reachability error.',
    }),
    true,
  );
  assert.equal(
    isTransientConnectionClosedError({
      code: 'P2002',
      message: 'Unique constraint failed on the fields: (`email`)',
    }),
    false,
  );
  assert.equal(isTransientConnectionClosedError(null), false);
});

test('isNeonDatabaseUrl and createDatabaseAdapter select PrismaNeon for Neon hosts and PrismaPg otherwise', () => {
  assert.equal(
    isNeonDatabaseUrl(
      'postgresql://user:pass@ep-cool-rain-pooler.eu-west-2.aws.neon.tech/neondb?sslmode=require',
    ),
    true,
  );
  assert.equal(
    isNeonDatabaseUrl('postgresql://user:pass@localhost:5432/flowmenu'),
    false,
  );
  assert.equal(isNeonDatabaseUrl('not-a-valid-url'), false);

  const neonAdapter = createDatabaseAdapter(
    'postgresql://user:pass@ep-cool-rain-pooler.eu-west-2.aws.neon.tech/neondb?sslmode=require',
    'test',
  );
  assert.equal(neonAdapter.adapterName, '@prisma/adapter-neon');
  assert.equal(neonAdapter.provider, 'postgres');

  const pgAdapter = createDatabaseAdapter(
    'postgresql://user:pass@localhost:5432/flowmenu',
    'test',
  );
  assert.equal(pgAdapter.adapterName, '@prisma/adapter-pg');
  assert.equal(pgAdapter.provider, 'postgres');
});

test('resolvePoolParameters enforces tighter limits and allowExitOnIdle in serverless environments', () => {
  const serverlessPool = resolvePoolParameters(true);
  assert.equal(serverlessPool.max, 5);
  assert.equal(serverlessPool.connectionTimeoutMillis, 15_000);
  assert.equal(serverlessPool.idleTimeoutMillis, 10_000);
  assert.equal(serverlessPool.allowExitOnIdle, true);

  const longRunningPool = resolvePoolParameters(false);
  assert.equal(longRunningPool.max, 10);
  assert.equal(longRunningPool.connectionTimeoutMillis, 15_000);
  assert.equal(longRunningPool.idleTimeoutMillis, 30_000);
  assert.equal(longRunningPool.allowExitOnIdle, false);
});

test('enhancePostgresUrlForPool appends connect_timeout and pool_timeout without clobbering existing params', () => {
  const enhanced = enhancePostgresUrlForPool(
    'postgresql://user:pass@ep-cool-rain.eu-west-2.aws.neon.tech/neondb?sslmode=require',
  );
  const parsed = new URL(enhanced);
  assert.equal(parsed.searchParams.get('sslmode'), 'require');
  assert.equal(parsed.searchParams.get('connect_timeout'), '15');
  assert.equal(parsed.searchParams.get('pool_timeout'), '15');

  const preserved = enhancePostgresUrlForPool(
    'postgresql://user:pass@localhost:5432/flowmenu?connect_timeout=30&pool_timeout=20',
  );
  const parsedPreserved = new URL(preserved);
  assert.equal(parsedPreserved.searchParams.get('connect_timeout'), '30');
  assert.equal(parsedPreserved.searchParams.get('pool_timeout'), '20');
});

test('summarizePrismaEventMessage strips paths and source snippets and emits code-only summary in production', () => {
  const raw =
    'Invalid `prisma.userSession.findUnique()` invocation in /app/applet/src/server/routes/auth.routes.ts:804:48 801 await ensureAuthSchemaOnce(prisma); Raw query failed. Code: `42P01`. Message: `relation "rate_limit_buckets" does not exist`';

  const prodSummary = summarizePrismaEventMessage(raw, 'production');
  assert.equal(prodSummary, 'DATABASE_QUERY_ERROR (42P01)');

  const devSummary = summarizePrismaEventMessage(raw, 'development');
  assert.ok(!devSummary.includes('/app/applet'));
  assert.ok(!devSummary.includes('ensureAuthSchemaOnce'));
  assert.ok(devSummary.includes('42P01'));
});

test('disconnectPrismaClient disconnects and clears cached global client', async () => {
  let disconnected = false;
  globalThis._flowmenuPrisma = {
    $disconnect: async () => {
      disconnected = true;
    },
  } as unknown as PrismaClient;

  await disconnectPrismaClient();
  assert.equal(disconnected, true);
  assert.equal(globalThis._flowmenuPrisma, undefined);
});
