import test from 'node:test';
import assert from 'node:assert/strict';
import {
  enhancePostgresUrlForPool,
  isTransientConnectionClosedError,
  summarizePrismaEventMessage,
} from './prisma';

test('isTransientConnectionClosedError detects Neon idle socket closure and Prisma P1017', () => {
  assert.equal(
    isTransientConnectionClosedError(
      'Error in PostgreSQL connection: Error { kind: Closed, cause: None }',
    ),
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
      code: 'P2002',
      message: 'Unique constraint failed on the fields: (`email`)',
    }),
    false,
  );
  assert.equal(isTransientConnectionClosedError(null), false);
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
