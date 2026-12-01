import http from 'node:http';
import test from 'node:test';
import assert from 'node:assert/strict';
import type { PrismaClient } from '@prisma/client';
import { createApiApp } from '../app.ts';
import { syncExpiredSubscriptions } from '../services/subscriptionEnforcement.ts';
import { verifyGoogleIdToken } from '../security/googleOAuth.ts';

async function withTestApiServer(run: (baseUrl: string) => Promise<void>): Promise<void> {
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'test';
  const app = createApiApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (prevNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = prevNodeEnv;
    }
  }
}

test('API returns X-Request-Id header and handles 401/400/404/CORS error contracts consistently', async () => {
  const prevDbUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgresql://audit:audit@127.0.0.1:5432/flowmenu_test';

  try {
    await withTestApiServer(async (baseUrl) => {
      const resHealth = await fetch(`${baseUrl}/api/health`, {
        headers: { 'X-Request-Id': 'req-audit-check-01' },
      });
      assert.equal(resHealth.status, 200);
      assert.equal(resHealth.headers.get('x-request-id'), 'req-audit-check-01');
      assert.equal(resHealth.headers.get('x-content-type-options'), 'nosniff');

      const resUnauth = await fetch(`${baseUrl}/api/restaurants`);
      assert.equal(resUnauth.status, 401);
      const unauthJson = (await resUnauth.json()) as Record<string, unknown>;
      assert.equal(unauthJson.error, 'UNAUTHORIZED');
      assert.ok(resUnauth.headers.get('x-request-id'));

      const resAdminUnauth = await fetch(`${baseUrl}/api/admin/overview`);
      assert.equal(resAdminUnauth.status, 401);

      const resInvalidJson = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{"email":',
      });
      assert.equal(resInvalidJson.status, 400);
      const invalidJsonBody = (await resInvalidJson.json()) as Record<string, unknown>;
      assert.equal(invalidJsonBody.error, 'INVALID_JSON');

      const resValidation = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'not-an-email', password: '' }),
      });
      assert.equal(resValidation.status, 400);
      const validationBody = (await resValidation.json()) as Record<string, unknown>;
      assert.equal(validationBody.error, 'VALIDATION_ERROR');

      const resNotFound = await fetch(`${baseUrl}/api/endpoint-inexistente-audit`);
      assert.equal(resNotFound.status, 404);
      const notFoundBody = (await resNotFound.json()) as Record<string, unknown>;
      assert.equal(notFoundBody.error, 'NOT_FOUND');

      const resForbiddenCors = await fetch(`${baseUrl}/api/health`, {
        headers: { Origin: 'https://evil-cors-site.example.com' },
      });
      assert.equal(resForbiddenCors.status, 403);
      const corsBody = (await resForbiddenCors.json()) as Record<string, unknown>;
      assert.equal(corsBody.error, 'CORS_FORBIDDEN');
    });
  } finally {
    if (prevDbUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = prevDbUrl;
    }
  }
});

test('Public API returns 503 DATABASE_UNCONFIGURED cleanly when DATABASE_URL is absent', async () => {
  const prevDbUrl = process.env.DATABASE_URL;
  const prevDirectUrl = process.env.DIRECT_URL;
  delete process.env.DATABASE_URL;
  delete process.env.DIRECT_URL;

  try {
    await withTestApiServer(async (baseUrl) => {
      const resMenu = await fetch(`${baseUrl}/api/public/menus/tasca-teste`);
      assert.equal(resMenu.status, 503);
      const body = (await resMenu.json()) as Record<string, unknown>;
      assert.equal(body.error, 'DATABASE_UNCONFIGURED');

      const resOrder = await fetch(`${baseUrl}/api/public/orders/tasca-teste`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Cliente Teste',
          items: [{ productId: '11111111-1111-4111-8111-111111111111', quantity: 1 }],
        }),
      });
      assert.equal(resOrder.status, 503);
    });
  } finally {
    if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
    if (prevDirectUrl !== undefined) process.env.DIRECT_URL = prevDirectUrl;
  }
});

test('syncExpiredSubscriptions suspends multiple restaurants in batched queries with bounded transaction timeouts', async () => {
  let subUpdateManyCount = 0;
  let restaurantUpdateManyCount = 0;
  let txOptionsSeen: { maxWait?: number; timeout?: number } | undefined;
  let suspendedRestaurantIds: string[] = [];

  const mockPrisma = {
    subscription: {
      findMany: async () => [
        { id: 'sub-1', restaurantId: 'rest-1' },
        { id: 'sub-2', restaurantId: 'rest-2' },
        { id: 'sub-3', restaurantId: 'rest-1' },
      ],
    },
    $transaction: async (
      fn: (tx: unknown) => Promise<void>,
      opts?: { maxWait?: number; timeout?: number },
    ) => {
      txOptionsSeen = opts;
      const tx = {
        subscription: {
          updateMany: async () => {
            subUpdateManyCount += 1;
            return { count: 3 };
          },
          findMany: async () => [{ restaurantId: 'rest-1' }],
        },
        restaurant: {
          updateMany: async (args: { where: { id: { in: string[] } } }) => {
            restaurantUpdateManyCount += 1;
            suspendedRestaurantIds = args.where.id.in;
            return { count: suspendedRestaurantIds.length };
          },
        },
      };
      await fn(tx);
    },
  } as unknown as PrismaClient;

  const updated = await syncExpiredSubscriptions(mockPrisma, { force: true });
  assert.equal(updated, 3);
  assert.equal(subUpdateManyCount, 1);
  assert.equal(restaurantUpdateManyCount, 1);
  assert.deepEqual(suspendedRestaurantIds, ['rest-2']);
  assert.deepEqual(txOptionsSeen, { maxWait: 5000, timeout: 10000 });
});

test('verifyGoogleIdToken propagates network/timeout failure instead of hanging', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new DOMException('The operation was aborted due to timeout', 'AbortError');
  }) as typeof fetch;

  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'missing-kid' }))
    .toString('base64url');
  const fakeToken = `${header}.eyJzdWIiOiIxIn0.c2ln`;

  try {
    await assert.rejects(
      () =>
        verifyGoogleIdToken(fakeToken, {
          expectedClientId: 'demo.apps.googleusercontent.com',
          expectedNonce: 'nonce-123',
        }),
      /aborted|timeout/i,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
