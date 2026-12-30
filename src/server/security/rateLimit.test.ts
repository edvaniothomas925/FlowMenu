import test from 'node:test';
import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import {
  createBruteForceGuard,
  createDistributedBruteForceGuard,
  createDistributedRateLimiter,
  createRateLimiter,
} from './rateLimit.ts';

function createMockReq(ip: string, path = '/login', userId?: string): Request {
  return {
    ip,
    path,
    socket: { remoteAddress: ip },
    ...(userId ? { auth: { userId } } : {}),
  } as unknown as Request;
}

function createMockRes() {
  const headers = new Map<string, string>();
  let statusCode = 200;
  let body: unknown = null;

  const res = {
    setHeader(name: string, value: string) {
      headers.set(name, value);
      return res;
    },
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      body = payload;
      return res;
    },
  } as unknown as Response;

  return {
    res,
    getStatus: () => statusCode,
    getBody: () => body,
    getHeader: (name: string) => headers.get(name),
  };
}

test('createRateLimiter enforces maxRequests, sets rate headers, and returns 429 with Retry-After', () => {
  const limiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 2,
    message: 'Demasiados pedidos.',
    keyPrefix: 'auth-login',
  });

  const req = createMockReq('192.0.2.10');

  let nextCalls = 0;
  const r1 = createMockRes();
  limiter(req, r1.res, () => {
    nextCalls += 1;
  });
  assert.equal(nextCalls, 1);
  assert.equal(r1.getHeader('X-RateLimit-Limit'), '2');
  assert.equal(r1.getHeader('X-RateLimit-Remaining'), '1');

  const r2 = createMockRes();
  limiter(req, r2.res, () => {
    nextCalls += 1;
  });
  assert.equal(nextCalls, 2);
  assert.equal(r2.getHeader('X-RateLimit-Remaining'), '0');

  const r3 = createMockRes();
  limiter(req, r3.res, () => {
    nextCalls += 1;
  });
  assert.equal(nextCalls, 2);
  assert.equal(r3.getStatus(), 429);
  assert.equal(r3.getHeader('X-RateLimit-Remaining'), '0');
  assert.ok(Number(r3.getHeader('Retry-After')) >= 1);
  assert.deepEqual(r3.getBody(), {
    error: 'RATE_LIMITED',
    message: 'Demasiados pedidos.',
  });
});

test('createRateLimiter isolates buckets across different keyPrefix scopes on the same IP', () => {
  const loginLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 1,
    message: 'Limite login.',
    keyPrefix: 'login',
  });
  const uploadLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 1,
    message: 'Limite upload.',
    keyPrefix: 'upload',
  });

  const req = createMockReq('198.51.100.7', '/shared');
  let passed = 0;

  loginLimiter(req, createMockRes().res, () => {
    passed += 1;
  });
  uploadLimiter(req, createMockRes().res, () => {
    passed += 1;
  });

  assert.equal(passed, 2);
});

test('createRateLimiter supports custom keyGenerator to isolate per-user PIN updates', () => {
  const pinChangeLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 2,
    keyPrefix: 'pin_change',
    keyGenerator: (req) => {
      const authReq = req as Request & { auth?: { userId?: string } };
      return `${authReq.auth?.userId ?? 'anon'}:${req.ip}`;
    },
    message: 'Demasiadas alterações de PIN.',
  });

  const user1Req = createMockReq('203.0.113.5', '/profile', 'user-1');
  const user2Req = createMockReq('203.0.113.5', '/profile', 'user-2');

  let u1Passed = 0;
  let u2Passed = 0;
  pinChangeLimiter(user1Req, createMockRes().res, () => {
    u1Passed += 1;
  });
  pinChangeLimiter(user1Req, createMockRes().res, () => {
    u1Passed += 1;
  });
  const u1Blocked = createMockRes();
  pinChangeLimiter(user1Req, u1Blocked.res, () => {
    u1Passed += 1;
  });

  pinChangeLimiter(user2Req, createMockRes().res, () => {
    u2Passed += 1;
  });

  assert.equal(u1Passed, 2);
  assert.equal(u1Blocked.getStatus(), 429);
  assert.equal(u2Passed, 1);
});

test('createBruteForceGuard locks target account after 5 failures even across rotating IPs and unlocks after expiry', () => {
  const guard = createBruteForceGuard({
    windowMs: 15 * 60_000,
    blockDurationMs: 15 * 60_000,
    maxFailuresPerTarget: 5,
    maxFailuresPerIp: 10,
    keyPrefix: 'pwd_test',
    lockoutMessagePrefix: 'Demasiadas tentativas falhadas de palavra-passe.',
  });

  const baseTime = 1_700_000_000_000;
  const targetEmail = 'admin@restaurante.ao';

  for (let i = 0; i < 4; i += 1) {
    const rotatingReq = createMockReq(`198.51.100.${i + 1}`);
    assert.equal(guard.check(rotatingReq, createMockRes().res, targetEmail, baseTime + i * 1000), true);
    const res = guard.recordFailure(rotatingReq, targetEmail, baseTime + i * 1000);
    assert.equal(res.locked, false);
    assert.equal(res.remainingAttempts, 4 - i);
  }

  // 5th failed attempt from a 5th IP locks the account
  const fifthReq = createMockReq('198.51.100.55');
  const fifthResult = guard.recordFailure(fifthReq, targetEmail, baseTime + 5000);
  assert.equal(fifthResult.locked, true);
  assert.equal(fifthResult.remainingAttempts, 0);

  // Subsequent attempt from yet another IP is immediately blocked with 429
  const sixthReq = createMockReq('198.51.100.99');
  const blockedRes = createMockRes();
  const allowed = guard.check(sixthReq, blockedRes.res, targetEmail, baseTime + 6000);
  assert.equal(allowed, false);
  assert.equal(blockedRes.getStatus(), 429);
  assert.ok(Number(blockedRes.getHeader('Retry-After')) >= 890);

  // After 15 minutes + 1s, the lockout expires cleanly
  const afterLockout = baseTime + 5000 + 15 * 60_000 + 1000;
  assert.equal(guard.check(sixthReq, createMockRes().res, targetEmail, afterLockout), true);
});

test('createBruteForceGuard blocks IP spraying across distinct accounts and resets target bucket on success', () => {
  const guard = createBruteForceGuard({
    windowMs: 15 * 60_000,
    blockDurationMs: 15 * 60_000,
    maxFailuresPerTarget: 5,
    maxFailuresPerIp: 3,
    keyPrefix: 'pin_test',
    lockoutMessagePrefix: 'Demasiadas tentativas falhadas de PIN de segurança.',
  });

  const now = 1_700_000_000_000;
  const userReq = createMockReq('203.0.113.44');

  // 2 failures on user-A then success clears user-A failure count
  guard.recordFailure(userReq, 'user-a', now);
  guard.recordFailure(userReq, 'user-a', now + 100);
  guard.recordSuccess(userReq, 'user-a');
  assert.equal(guard.inspectStatus(userReq, 'user-a', now + 200).remainingAttempts, 1); // IP still has 2/3 failures

  // 3rd failure from same IP on user-b triggers IP-level lockout
  const third = guard.recordFailure(userReq, 'user-b', now + 300);
  assert.equal(third.locked, true);
  const blockedRes = createMockRes();
  assert.equal(guard.check(userReq, blockedRes.res, 'user-c', now + 400), false);
  assert.equal(blockedRes.getStatus(), 429);
});

test('createDistributedRateLimiter and createDistributedBruteForceGuard enforce limits cleanly in test fallback mode', async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'test';
  try {
    const limiter = createDistributedRateLimiter({
      windowMs: 60_000,
      maxRequests: 1,
      message: 'Limite distribuído.',
      keyPrefix: 'dist_test',
    });

    const req = createMockReq('198.51.100.88', '/dist');
    let nextCalls = 0;
    await limiter(req, createMockRes().res, () => {
      nextCalls += 1;
    });
    assert.equal(nextCalls, 1);

    const blocked = createMockRes();
    await limiter(req, blocked.res, () => {
      nextCalls += 1;
    });
    assert.equal(nextCalls, 1);
    assert.equal(blocked.getStatus(), 429);

    const guard = createDistributedBruteForceGuard({
      windowMs: 60_000,
      blockDurationMs: 60_000,
      maxFailuresPerTarget: 2,
      maxFailuresPerIp: 5,
      keyPrefix: 'dist_bf_test',
      lockoutMessagePrefix: 'Demasiadas tentativas.',
    });
    assert.equal(await guard.check(req, createMockRes().res, 'alice@flowmenu.ao'), true);
    await guard.recordFailure(req, 'alice@flowmenu.ao');
    const second = await guard.recordFailure(req, 'alice@flowmenu.ao');
    assert.equal(second.locked, true);
    const lockedRes = createMockRes();
    assert.equal(await guard.check(req, lockedRes.res, 'alice@flowmenu.ao'), false);
    assert.equal(lockedRes.getStatus(), 429);
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
  }
});


