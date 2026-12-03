import { generateKeyPairSync, sign as cryptoSign } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGoogleAuthorizationUrl,
  createSignedGoogleOAuthState,
  isAllowedOpenerOrigin,
  renderGoogleFragmentBridgeHtml,
  resolveGoogleRedirectUri,
  verifyGoogleOAuthState,
  verifySignedGoogleJwtWithJwk,
} from './googleOAuth.ts';
import type { GoogleJwk } from './googleOAuth.ts';

function toBase64Url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

function signTestRs256Jwt(
  payload: Record<string, unknown>,
  privateKey: KeyObject,
  kid: string,
): string {
  const header = toBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid }));
  const body = toBase64Url(JSON.stringify(payload));
  const signature = cryptoSign('RSA-SHA256', Buffer.from(`${header}.${body}`), privateKey);
  return `${header}.${body}.${toBase64Url(signature)}`;
}

test('resolveGoogleRedirectUri prefers HTTPS requestOrigin when APP_URL is localhost and strips trailing slashes', () => {
  assert.equal(
    resolveGoogleRedirectUri({
      appUrlEnv: 'https://flowmenu.vercel.app/',
      fallbackAppUrl: 'http://localhost:3000',
      requestOrigin: 'https://preview.vercel.app',
    }),
    'https://flowmenu.vercel.app/api/auth/google/callback',
  );

  assert.equal(
    resolveGoogleRedirectUri({
      appUrlEnv: 'http://localhost:3000',
      fallbackAppUrl: 'http://localhost:3000',
      requestOrigin: 'https://ais-dev-123.europe-west2.run.app',
    }),
    'https://ais-dev-123.europe-west2.run.app/api/auth/google/callback',
  );
});

test('createSignedGoogleOAuthState and verifyGoogleOAuthState validate HMAC, nonce, rememberMe, and expiry', () => {
  const secret = 'test-secret-0123456789abcdef0123456789abcdef';
  const { state, nonce } = createSignedGoogleOAuthState(
    { rememberMe: true, openerOrigin: 'https://flowmenu.vercel.app' },
    secret,
    600,
    1_700_000_000,
  );

  const valid = verifyGoogleOAuthState(state, secret, 1_700_000_100);
  assert.ok(valid);
  assert.equal(valid.nonce, nonce);
  assert.equal(valid.rememberMe, true);
  assert.equal(valid.openerOrigin, 'https://flowmenu.vercel.app');

  assert.equal(verifyGoogleOAuthState(state, secret, 1_700_000_700), null);
  assert.equal(verifyGoogleOAuthState(`${state}tampered`, secret, 1_700_000_100), null);
});

test('isAllowedOpenerOrigin accepts AI Studio / configured / localhost origins and rejects untrusted and foreign vercel.app origins', () => {
  assert.equal(
    isAllowedOpenerOrigin({
      candidateOrigin: 'https://ais-dev-demo.europe-west2.run.app',
      requestOrigin: 'http://localhost:3000',
      allowedOrigins: ['http://localhost:3000'],
    }),
    'https://ais-dev-demo.europe-west2.run.app',
  );

  assert.equal(
    isAllowedOpenerOrigin({
      candidateOrigin: 'https://ais-pre-app.europe-west1.run.app',
      requestOrigin: 'http://localhost:3000',
      allowedOrigins: ['http://localhost:3000'],
    }),
    'https://ais-pre-app.europe-west1.run.app',
  );

  assert.equal(
    isAllowedOpenerOrigin({
      candidateOrigin: 'https://evil-attacker.run.app',
      requestOrigin: 'https://flowmenu.vercel.app',
      allowedOrigins: ['https://flowmenu.vercel.app'],
    }),
    'https://flowmenu.vercel.app',
  );

  assert.equal(
    isAllowedOpenerOrigin({
      candidateOrigin: 'https://attacker-123.a.run.app',
      requestOrigin: 'https://flowmenu.vercel.app',
      allowedOrigins: ['https://flowmenu.vercel.app'],
    }),
    'https://flowmenu.vercel.app',
  );

  assert.equal(
    isAllowedOpenerOrigin({
      candidateOrigin: 'https://evil-app.vercel.app',
      requestOrigin: 'https://flowmenu.vercel.app',
      allowedOrigins: ['https://flowmenu.vercel.app'],
    }),
    'https://flowmenu.vercel.app',
  );

  assert.equal(
    isAllowedOpenerOrigin({
      candidateOrigin: 'https://attacker.evil.com',
      requestOrigin: 'https://flowmenu.vercel.app',
      allowedOrigins: ['https://flowmenu.vercel.app'],
    }),
    'https://flowmenu.vercel.app',
  );
});

test('buildGoogleAuthorizationUrl uses response_type=id_token with nonce and Client ID only', () => {
  const authUrl = new URL(
    buildGoogleAuthorizationUrl({
      clientId: '123-abc.apps.googleusercontent.com',
      redirectUri: 'https://flowmenu.vercel.app/api/auth/google/callback',
      state: 'signed-state',
      nonce: 'nonce-abc',
    }),
  );

  assert.equal(authUrl.origin + authUrl.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(authUrl.searchParams.get('client_id'), '123-abc.apps.googleusercontent.com');
  assert.equal(authUrl.searchParams.get('response_type'), 'id_token');
  assert.equal(authUrl.searchParams.get('scope'), 'openid email profile');
  assert.equal(authUrl.searchParams.get('state'), 'signed-state');
  assert.equal(authUrl.searchParams.get('nonce'), 'nonce-abc');
});

test('verifySignedGoogleJwtWithJwk verifies RS256 signature, audience, nonce, issuer, and expiry', () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = {
    ...(publicKey.export({ format: 'jwk' }) as Record<string, unknown>),
    kid: 'google-key-1',
    kty: 'RSA',
  } as GoogleJwk;

  const clientId = '123456-demo.apps.googleusercontent.com';
  const now = 1_700_000_000;

  const validJwt = signTestRs256Jwt(
    {
      iss: 'https://accounts.google.com',
      aud: clientId,
      sub: 'google-sub-123',
      email: 'edvanio@gmail.com',
      email_verified: true,
      name: 'Edvânio Tomás',
      nonce: 'nonce-123',
      iat: now,
      exp: now + 3600,
    },
    privateKey,
    'google-key-1',
  );

  const verified = verifySignedGoogleJwtWithJwk(validJwt, jwk, {
    expectedAudience: clientId,
    expectedNonce: 'nonce-123',
    nowSeconds: now + 10,
  });
  assert.ok(verified);
  assert.equal(verified.sub, 'google-sub-123');
  assert.equal(verified.email, 'edvanio@gmail.com');

  // Wrong audience must be rejected
  assert.equal(
    verifySignedGoogleJwtWithJwk(validJwt, jwk, {
      expectedAudience: 'other-client.apps.googleusercontent.com',
      expectedNonce: 'nonce-123',
      nowSeconds: now + 10,
    }),
    null,
  );

  // Wrong nonce must be rejected
  assert.equal(
    verifySignedGoogleJwtWithJwk(validJwt, jwk, {
      expectedAudience: clientId,
      expectedNonce: 'wrong-nonce',
      nowSeconds: now + 10,
    }),
    null,
  );

  // Expired token must be rejected
  assert.equal(
    verifySignedGoogleJwtWithJwk(validJwt, jwk, {
      expectedAudience: clientId,
      expectedNonce: 'nonce-123',
      nowSeconds: now + 4000,
    }),
    null,
  );
});

test('renderGoogleFragmentBridgeHtml uses per-response CSP nonce and clears hash securely', () => {
  const { html, cspHeader } = renderGoogleFragmentBridgeHtml({
    fallbackOrigin: 'https://flowmenu.vercel.app',
    allowedOrigins: ['https://flowmenu.vercel.app'],
  });

  assert.match(cspHeader, /script-src 'nonce-[A-Za-z0-9+/=]+'/);
  assert.ok(html.includes('FLOWMENU_GOOGLE_ID_TOKEN'));
  assert.ok(html.includes('history.replaceState'));
  assert.ok(!html.includes(".endsWith('.run.app')"));
  assert.ok(html.includes('ais-(?:dev|pre)-'));
});
