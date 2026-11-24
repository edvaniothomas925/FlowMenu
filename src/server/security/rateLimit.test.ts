import test from 'node:test';
import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import { createRateLimiter } from './rateLimit.ts';

function createMockReq(ip: string, path = '/login'): Request {
  return {
    ip,
    path,
    socket: { remoteAddress: ip },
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
