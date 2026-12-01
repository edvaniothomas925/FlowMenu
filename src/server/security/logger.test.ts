import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildApiLogRecord,
  redactSensitiveData,
  resolveRequestId,
  sanitizeLogMessage,
} from './logger.ts';

test('resolveRequestId preserves safe alphanumeric request IDs and replaces invalid ones', () => {
  assert.equal(resolveRequestId('req_abc-123.456'), 'req_abc-123.456');

  const generatedFromMissing = resolveRequestId(undefined);
  assert.match(generatedFromMissing, /^[0-9a-f-]{36}$/i);

  const generatedFromUnsafe = resolveRequestId('bad id\nwith\rnewlines');
  assert.match(generatedFromUnsafe, /^[0-9a-f-]{36}$/i);
});

test('sanitizeLogMessage strips PostgreSQL connection strings and Bearer tokens', () => {
  const err = new Error(
    'Failed connecting to postgresql://user:SuperSecret123@ep-cool-sky.aws.neon.tech/neondb?sslmode=require with Bearer eyJhbGciOiJIUzI1NiJ9.abc.def',
  );
  const sanitized = sanitizeLogMessage(err);
  assert.ok(!sanitized.includes('SuperSecret123'));
  assert.ok(!sanitized.includes('eyJhbGciOiJIUzI1NiJ9'));
  assert.ok(sanitized.includes('postgresql://[REDACTED]'));
  assert.ok(sanitized.includes('Bearer [REDACTED]'));
});

test('redactSensitiveData recursively masks credentials, PINs, tokens, cookies, IBANs, and proof URLs', () => {
  const redacted = redactSensitiveData({
    userId: 'usr-1',
    password: 'my-password',
    pin: '1234',
    nested: {
      refreshToken: 'rt-secret',
      iban: 'AO06000000000000000000000',
      proofUrl: 'https://res.cloudinary.com/demo/proof.png',
      note: 'safe-value',
    },
    items: [{ token: 'abc', count: 2 }],
  }) as Record<string, unknown>;

  assert.equal(redacted.userId, 'usr-1');
  assert.equal(redacted.password, '[REDACTED]');
  assert.equal(redacted.pin, '[REDACTED]');

  const nested = redacted.nested as Record<string, unknown>;
  assert.equal(nested.refreshToken, '[REDACTED]');
  assert.equal(nested.iban, '[REDACTED]');
  assert.equal(nested.proofUrl, '[REDACTED]');
  assert.equal(nested.note, 'safe-value');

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
