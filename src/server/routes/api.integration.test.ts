import http from 'node:http';
import test from 'node:test';
import assert from 'node:assert/strict';
import type { PrismaClient } from '../../generated/prisma/client.ts';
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

test('API rejects forged Bearer tokens, CSRF session refresh attempts from untrusted origins, and unauthenticated onboarding calls', async () => {
  const prevDbUrl = process.env.DATABASE_URL;
  const prevJwtSecret = process.env.JWT_SECRET;
  const prevAppUrl = process.env.APP_URL;
  process.env.DATABASE_URL = 'postgresql://audit:audit@127.0.0.1:5432/flowmenu_test';
  process.env.JWT_SECRET = 'integration-test-secret-0123456789abcdef';
  process.env.APP_URL = 'https://flowmenu.ao';

  try {
    await withTestApiServer(async (baseUrl) => {
      const forgedHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
      const forgedPayload = Buffer.from(
        JSON.stringify({
          sub: '11111111-1111-4111-8111-111111111111',
          email: 'attacker@evil.example.com',
          role: 'SUPER_ADMIN',
          jti: 'forged-jti',
          iat: Math.floor(Date.now() / 1000),
          exp: Math.floor(Date.now() / 1000) + 3600,
        }),
      ).toString('base64url');

      const resForged = await fetch(`${baseUrl}/api/admin/overview`, {
        headers: { Authorization: `Bearer ${forgedHeader}.${forgedPayload}.` },
      });
      assert.equal(resForged.status, 401);
      const forgedJson = (await resForged.json()) as Record<string, unknown>;
      assert.equal(forgedJson.error, 'INVALID_TOKEN');

      const resOnboarding = await fetch(`${baseUrl}/api/auth/complete-onboarding`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Tester',
          phone: '+244923000000',
          pin: '1357',
          accountType: 'customer',
        }),
      });
      assert.equal(resOnboarding.status, 401);

      const resMissingCsrf = await fetch(`${baseUrl}/api/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      assert.equal(resMissingCsrf.status, 403);
      const csrfJson = (await resMissingCsrf.json()) as Record<string, unknown>;
      assert.equal(csrfJson.error, 'CSRF_FORBIDDEN');

      const resUntrustedRunAppCors = await fetch(`${baseUrl}/api/auth/refresh`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'FlowMenu',
          Origin: 'https://evil-attacker.run.app',
        },
      });
      assert.equal(resUntrustedRunAppCors.status, 403);

      const resBadDemoKey = await fetch(`${baseUrl}/api/auth/demo-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountKey: 'SUPER_ADMIN' }),
      });
      assert.equal(resBadDemoKey.status, 400);
      const badDemoBody = (await resBadDemoKey.json()) as Record<string, unknown>;
      assert.equal(badDemoBody.error, 'VALIDATION_ERROR');
    });
  } finally {
    if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDbUrl;

    if (prevJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevJwtSecret;

    if (prevAppUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = prevAppUrl;
  }
});

test('API hides architecture & demo-login in production and guards forgot/reset password, diagnostic leads, and admin audit routes', async () => {
  const prevDbUrl = process.env.DATABASE_URL;
  const prevDirectUrl = process.env.DIRECT_URL;
  const prevVercelEnv = process.env.VERCEL_ENV;
  const prevDemoEnabled = process.env.ENABLE_DEMO_ACCOUNTS;
  const prevNodeEnv = process.env.NODE_ENV;

  try {
    // 1) In production without ENABLE_DEMO_ACCOUNTS=true, demo-login -> 403 and meta/architecture -> 404
    process.env.NODE_ENV = 'production';
    process.env.VERCEL_ENV = 'production';
    delete process.env.ENABLE_DEMO_ACCOUNTS;
    process.env.DATABASE_URL = 'postgresql://audit:audit@127.0.0.1:5432/flowmenu_test';

    const prodApp = createApiApp();
    const prodServer = http.createServer(prodApp);
    await new Promise<void>((resolve) => prodServer.listen(0, '127.0.0.1', resolve));
    try {
      const addr = prodServer.address();
      assert.ok(addr && typeof addr === 'object');
      const prodBase = `http://127.0.0.1:${addr.port}`;

      const demoRes = await fetch(`${prodBase}/api/auth/demo-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountKey: 'PRO' }),
      });
      assert.equal(demoRes.status, 403);

      const archRes = await fetch(`${prodBase}/api/meta/architecture`);
      assert.equal(archRes.status, 404);
    } finally {
      await new Promise<void>((resolve) => prodServer.close(() => resolve()));
    }

    // 2) Validation & auth checks in test mode
    process.env.DATABASE_URL = 'postgresql://audit:audit@127.0.0.1:5432/flowmenu_test';
    await withTestApiServer(async (baseUrl) => {
      const forgotBad = await fetch(`${baseUrl}/api/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'not-an-email' }),
      });
      assert.equal(forgotBad.status, 400);

      const resetBad = await fetch(`${baseUrl}/api/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'user@flowmenu.ao', code: '123', password: 'Password123' }),
      });
      assert.equal(resetBad.status, 400);

      const recoveryListUnauth = await fetch(`${baseUrl}/api/admin/password-recovery`);
      assert.equal(recoveryListUnauth.status, 401);

      const recoveryApproveUnauth = await fetch(
        `${baseUrl}/api/admin/password-recovery/00000000-0000-4000-8000-000000000001/approve`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identityConfirmed: true }),
        },
      );
      assert.equal(recoveryApproveUnauth.status, 401);

      const leadBad = await fetch(`${baseUrl}/api/public/diagnostic-leads`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ businessType: '', recommendedPlan: 'INVALID' }),
      });
      assert.equal(leadBad.status, 400);

      const auditUnauth = await fetch(`${baseUrl}/api/admin/audit-logs`);
      assert.equal(auditUnauth.status, 401);

      const leadsUnauth = await fetch(`${baseUrl}/api/admin/diagnostic-leads`);
      assert.equal(leadsUnauth.status, 401);
    });

    // 3) 503 DATABASE_UNCONFIGURED on forgot-password & diagnostic-leads when DB is absent
    delete process.env.DATABASE_URL;
    delete process.env.DIRECT_URL;
    await withTestApiServer(async (baseUrl) => {
      const forgotNoDb = await fetch(`${baseUrl}/api/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'gestor@flowmenu.ao' }),
      });
      assert.equal(forgotNoDb.status, 503);

      const leadNoDb = await fetch(`${baseUrl}/api/public/diagnostic-leads`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessType: 'Restaurante',
          orderChannel: 'WhatsApp',
          dailyOrdersBucket: '31 a 60',
          hasDigitalMenu: 'Menu físico',
          painPoints: ['pedidos'],
          recommendedPlan: 'PRO',
        }),
      });
      assert.equal(leadNoDb.status, 503);
    });
  } finally {
    if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDbUrl;

    if (prevDirectUrl === undefined) delete process.env.DIRECT_URL;
    else process.env.DIRECT_URL = prevDirectUrl;

    if (prevVercelEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = prevVercelEnv;

    if (prevDemoEnabled === undefined) delete process.env.ENABLE_DEMO_ACCOUNTS;
    else process.env.ENABLE_DEMO_ACCOUNTS = prevDemoEnabled;

    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
  }
});

test('API enforces strict CORS origin allowlist even when ALLOW_DEV_ORIGINS=true in development/preview', async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevAllowDev = process.env.ALLOW_DEV_ORIGINS;
  const prevDbUrl = process.env.DATABASE_URL;

  try {
    process.env.NODE_ENV = 'development';
    process.env.ALLOW_DEV_ORIGINS = 'true';
    process.env.DATABASE_URL = 'postgresql://audit:audit@127.0.0.1:5432/flowmenu_test';

    const devApp = createApiApp();
    const devServer = http.createServer(devApp);
    await new Promise<void>((resolve) => devServer.listen(0, '127.0.0.1', resolve));

    try {
      const addr = devServer.address();
      assert.ok(addr && typeof addr === 'object');
      const devBase = `http://127.0.0.1:${addr.port}`;

      const evilOriginRes = await fetch(`${devBase}/api/health`, {
        headers: { Origin: 'https://evil-cors-site.example.com' },
      });
      assert.equal(evilOriginRes.status, 403);
      const evilBody = (await evilOriginRes.json()) as Record<string, unknown>;
      assert.equal(evilBody.error, 'CORS_FORBIDDEN');

      const fakeRunAppRes = await fetch(`${devBase}/api/health`, {
        headers: { Origin: 'https://evil-attacker.run.app' },
      });
      assert.equal(fakeRunAppRes.status, 403);

      const allowedLocalRes = await fetch(`${devBase}/api/health`, {
        headers: { Origin: 'http://localhost:3000' },
      });
      assert.equal(allowedLocalRes.status, 200);
      assert.equal(allowedLocalRes.headers.get('access-control-allow-origin'), 'http://localhost:3000');

      const allowedAisPreviewRes = await fetch(`${devBase}/api/health`, {
        headers: { Origin: 'https://ais-pre-flowmenu.europe-west2.run.app' },
      });
      assert.equal(allowedAisPreviewRes.status, 200);
      assert.equal(
        allowedAisPreviewRes.headers.get('access-control-allow-origin'),
        'https://ais-pre-flowmenu.europe-west2.run.app',
      );
    } finally {
      await new Promise<void>((resolve) => devServer.close(() => resolve()));
    }
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;

    if (prevAllowDev === undefined) delete process.env.ALLOW_DEV_ORIGINS;
    else process.env.ALLOW_DEV_ORIGINS = prevAllowDev;

    if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDbUrl;
  }
});

test('Staging Preview mode restricts CORS and Google OAuth strictly to fixed APP_URL domain', async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevVercelEnv = process.env.VERCEL_ENV;
  const prevVercelUrl = process.env.VERCEL_URL;
  const prevAppUrl = process.env.APP_URL;
  const prevCorsOrigin = process.env.CORS_ORIGIN;
  const prevRedirectUri = process.env.GOOGLE_OAUTH_REDIRECT_URI;
  const prevGoogleClientId = process.env.GOOGLE_CLIENT_ID;
  const prevJwtSecret = process.env.JWT_SECRET;
  const prevDbUrl = process.env.DATABASE_URL;

  try {
    process.env.NODE_ENV = 'production';
    process.env.VERCEL_ENV = 'preview';
    process.env.VERCEL_URL = 'flowmenu-git-staging-preview.vercel.app';
    process.env.APP_URL = 'https://staging.flowmenu.ao';
    delete process.env.CORS_ORIGIN;
    process.env.GOOGLE_OAUTH_REDIRECT_URI = 'https://staging.flowmenu.ao/api/auth/google/callback';
    process.env.GOOGLE_CLIENT_ID = '123456-staging.apps.googleusercontent.com';
    process.env.JWT_SECRET = 'staging-integration-secret-0123456789abcdef';
    process.env.DATABASE_URL = 'postgresql://audit:audit@127.0.0.1:5432/flowmenu_staging';

    const stagingApp = createApiApp();
    const server = http.createServer(stagingApp);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

    try {
      const addr = server.address();
      assert.ok(addr && typeof addr === 'object');
      const base = `http://127.0.0.1:${addr.port}`;

      // 1. Dynamic Vercel preview origin must be rejected by CORS
      const dynamicPreviewCors = await fetch(`${base}/api/health`, {
        headers: { Origin: 'https://flowmenu-git-staging-preview.vercel.app' },
      });
      assert.equal(dynamicPreviewCors.status, 403);
      assert.equal(((await dynamicPreviewCors.json()) as { error: string }).error, 'CORS_FORBIDDEN');

      // 2. Fixed Staging domain must pass CORS
      const fixedStagingCors = await fetch(`${base}/api/health`, {
        headers: { Origin: 'https://staging.flowmenu.ao' },
      });
      assert.equal(fixedStagingCors.status, 200);
      assert.equal(
        fixedStagingCors.headers.get('access-control-allow-origin'),
        'https://staging.flowmenu.ao',
      );

      // 3. Google OAuth URL endpoint rejects unknown dynamic preview origin
      const oauthMismatchRes = await fetch(
        `${base}/api/auth/google/url?origin=${encodeURIComponent('https://flowmenu-git-staging-preview.vercel.app')}`,
        {
          headers: {
            Origin: 'https://staging.flowmenu.ao',
            'X-Forwarded-Host': 'staging.flowmenu.ao',
            'X-Forwarded-Proto': 'https',
          },
        },
      );
      assert.equal(oauthMismatchRes.status, 403);
      assert.equal(
        ((await oauthMismatchRes.json()) as { error: string }).error,
        'OAUTH_ORIGIN_MISMATCH',
      );

      // 4. Google OAuth URL endpoint issues auth URL targeting fixed Staging callback when origin matches
      const oauthOkRes = await fetch(
        `${base}/api/auth/google/url?origin=${encodeURIComponent('https://staging.flowmenu.ao')}`,
        {
          headers: {
            Origin: 'https://staging.flowmenu.ao',
            'X-Forwarded-Host': 'staging.flowmenu.ao',
            'X-Forwarded-Proto': 'https',
          },
        },
      );
      assert.equal(oauthOkRes.status, 200);
      const oauthPayload = (await oauthOkRes.json()) as { url: string };
      const googleUrl = new URL(oauthPayload.url);
      assert.equal(
        googleUrl.searchParams.get('redirect_uri'),
        'https://staging.flowmenu.ao/api/auth/google/callback',
      );

      // 5. Google OAuth callback rejects untrusted Host headers
      const untrustedCallbackRes = await fetch(`${base}/api/auth/google/callback`, {
        headers: {
          'X-Forwarded-Host': 'flowmenu-git-staging-preview.vercel.app',
          'X-Forwarded-Proto': 'https',
        },
      });
      assert.equal(untrustedCallbackRes.status, 403);
      assert.equal(
        ((await untrustedCallbackRes.json()) as { error: string }).error,
        'OAUTH_CALLBACK_ORIGIN_FORBIDDEN',
      );
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;

    if (prevVercelEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = prevVercelEnv;

    if (prevVercelUrl === undefined) delete process.env.VERCEL_URL;
    else process.env.VERCEL_URL = prevVercelUrl;

    if (prevAppUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = prevAppUrl;

    if (prevCorsOrigin === undefined) delete process.env.CORS_ORIGIN;
    else process.env.CORS_ORIGIN = prevCorsOrigin;

    if (prevRedirectUri === undefined) delete process.env.GOOGLE_OAUTH_REDIRECT_URI;
    else process.env.GOOGLE_OAUTH_REDIRECT_URI = prevRedirectUri;

    if (prevGoogleClientId === undefined) delete process.env.GOOGLE_CLIENT_ID;
    else process.env.GOOGLE_CLIENT_ID = prevGoogleClientId;

    if (prevJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevJwtSecret;

    if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDbUrl;
  }
});



