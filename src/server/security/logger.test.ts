import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildApiLogRecord,
  redactSensitiveData,
  resolveRequestId,
  resolveServerLogLevel,
  sanitizeLogMessage,
  shouldEmitApiRequestLog,
} from './logger.ts';

test('resolveRequestId preserves safe alphanumeric request IDs and replaces invalid ones', () => {
  assert.equal(resolveRequestId('req_abc-123.456'), 'req_abc-123.456');

  const generatedFromMissing = resolveRequestId(undefined);
  assert.match(generatedFromMissing, /^[0-9a-f-]{36}$/i);

  const generatedFromUnsafe = resolveRequestId('bad id\nwith\rnewlines');
  assert.match(generatedFromUnsafe, /^[0-9a-f-]{36}$/i);
});

test('sanitizeLogMessage strips DB URIs, Bearer tokens, JWTs, emails, IBANs, phones, and newlines', () => {
  const err = new Error(
    'Failed connecting to postgresql://user:SuperSecret123@ep-cool-sky.aws.neon.tech/neondb?sslmode=require\nBearer eyJhbGciOiJIUzI1NiJ9.abcdef123456.sig123456 for cliente@empresa.ao IBAN AO06000600000000000000001 tel +244 923 456 789 password=myPass123',
  );
  const sanitized = sanitizeLogMessage(err);
  assert.ok(!sanitized.includes('SuperSecret123'));
  assert.ok(!sanitized.includes('eyJhbGciOiJIUzI1NiJ9'));
  assert.ok(!sanitized.includes('cliente@empresa.ao'));
  assert.ok(!sanitized.includes('AO06000600000000000000001'));
  assert.ok(!sanitized.includes('923 456 789'));
  assert.ok(!sanitized.includes('myPass123'));
  assert.ok(!sanitized.includes('\n'));
  assert.ok(sanitized.includes('postgresql://[REDACTED]'));
  assert.ok(sanitized.includes('Bearer [REDACTED]'));
  assert.ok(sanitized.includes('[EMAIL_REDACTED]'));
  assert.ok(sanitized.includes('[IBAN_REDACTED]'));
  assert.ok(sanitized.includes('[PHONE_REDACTED]'));
});

test('redactSensitiveData recursively masks credentials, PII, PINs, tokens, cookies, IBANs, and Error instances', () => {
  const redacted = redactSensitiveData({
    userId: 'usr-1',
    password: 'my-password',
    pin: '1234',
    email: 'owner@restaurante.ao',
    phone: '+244923111222',
    err: new Error('Leak user@domain.ao with token=secret123'),
    nested: {
      refreshToken: 'rt-secret',
      iban: 'AO06000000000000000000000',
      proofUrl: 'https://res.cloudinary.com/demo/proof.png',
      note: 'safe-value',
      detail: 'contact admin@flowmenu.ao',
    },
    items: [{ token: 'abc', count: 2 }],
  }) as Record<string, unknown>;

  assert.equal(redacted.userId, 'usr-1');
  assert.equal(redacted.password, '[REDACTED]');
  assert.equal(redacted.pin, '[REDACTED]');
  assert.equal(redacted.email, '[REDACTED]');
  assert.equal(redacted.phone, '[REDACTED]');

  const errObj = redacted.err as { name: string; message: string };
  assert.equal(errObj.name, 'Error');
  assert.ok(!errObj.message.includes('user@domain.ao'));
  assert.ok(!errObj.message.includes('secret123'));

  const nested = redacted.nested as Record<string, unknown>;
  assert.equal(nested.refreshToken, '[REDACTED]');
  assert.equal(nested.iban, '[REDACTED]');
  assert.equal(nested.proofUrl, '[REDACTED]');
  assert.equal(nested.note, 'safe-value');
  assert.equal(nested.detail, 'contact [EMAIL_REDACTED]');

  const items = redacted.items as Array<Record<string, unknown>>;
  assert.equal(items[0].token, '[REDACTED]');
  assert.equal(items[0].count, 2);
});

test('buildApiLogRecord classifies 2xx info, 4xx or slow >=2500ms warn, and 5xx error', () => {
  const fastOk = buildApiLogRecord({
    requestId: 'req-12345678',
    method: 'GET',
    path: '/api/health',
    status: 200,
    durationMs: 18.4,
  });
  assert.equal(fastOk.level, 'info');
  assert.equal(fastOk.durationMs, 18);

  const slowOk = buildApiLogRecord({
    requestId: 'req-12345678',
    method: 'GET',
    path: '/api/orders',
    status: 200,
    durationMs: 2610,
    userId: 'usr-1',
  });
  assert.equal(slowOk.level, 'warn');
  assert.equal(slowOk.userId, 'usr-1');

  const unauth = buildApiLogRecord({
    requestId: 'req-12345678',
    method: 'GET',
    path: '/api/admin/overview',
    status: 401,
    durationMs: 5,
  });
  assert.equal(unauth.level, 'warn');

  const failure = buildApiLogRecord({
    requestId: 'req-12345678',
    method: 'POST',
    path: '/api/public/orders/demo',
    status: 503,
    durationMs: 40,
  });
  assert.equal(failure.level, 'error');
});

test('resolveServerLogLevel defaults to warn outside test and suppresses routine 2xx/guest-401 noise', () => {
  assert.equal(resolveServerLogLevel({ NODE_ENV: 'production' }), 'warn');
  assert.equal(resolveServerLogLevel({ NODE_ENV: 'development' }), 'warn');
  assert.equal(resolveServerLogLevel({ NODE_ENV: 'test' }), 'silent');
  assert.equal(resolveServerLogLevel({ NODE_ENV: 'production', LOG_LEVEL: 'info' }), 'info');
  assert.equal(
    resolveServerLogLevel({ NODE_ENV: 'production', FLOWMENU_LOG_LEVEL: 'debug' }),
    'warn',
  );

  assert.equal(
    shouldEmitApiRequestLog(
      { level: 'info', status: 200, path: '/api/public/menus' },
      { NODE_ENV: 'production' },
    ),
    false,
  );
  assert.equal(
    shouldEmitApiRequestLog(
      { level: 'warn', status: 401, path: '/api/auth/me' },
      { NODE_ENV: 'production' },
    ),
    false,
  );
  assert.equal(
    shouldEmitApiRequestLog(
      { level: 'warn', status: 401, path: '/api/admin/overview' },
      { NODE_ENV: 'production' },
    ),
    true,
  );
  assert.equal(
    shouldEmitApiRequestLog(
      { level: 'error', status: 500, path: '/api/orders' },
      { NODE_ENV: 'production' },
    ),
    true,
  );
  assert.equal(
    shouldEmitApiRequestLog(
      { level: 'info', status: 200, path: '/api/public/menus' },
      { NODE_ENV: 'development', LOG_LEVEL: 'info' },
    ),
    true,
  );
});

test('sanitizeLogMessage strips Prisma code snippets, server file paths, API keys, IPv4s, and JSON secrets', () => {
  const prismaSnippet =
    'Invalid `prisma.userSession.findUnique()` invocation in /app/applet/src/server/routes/auth.routes.ts:804:48 801 await ensureAuthSchemaOnce(prisma); The column `users.sessions_revoked_at` does not exist';
  const cleanedPrisma = sanitizeLogMessage(prismaSnippet);
  assert.ok(!cleanedPrisma.includes('/app/applet'));
  assert.ok(!cleanedPrisma.includes('ensureAuthSchemaOnce'));
  assert.ok(cleanedPrisma.includes('sessions_revoked_at'));

  const mixed = sanitizeLogMessage(
    'Failed re_1234567890abcdef1234 cloudinary://abc:def@cloud ip 198.51.100.42 {"email":"x@y.ao","password":"p1"}',
  );
  assert.ok(!mixed.includes('re_1234567890abcdef1234'));
  assert.ok(!mixed.includes('cloudinary://abc:def'));
  assert.ok(!mixed.includes('198.51.100.42'));
  assert.ok(!mixed.includes('x@y.ao'));
  assert.ok(!mixed.includes('p1'));
});

