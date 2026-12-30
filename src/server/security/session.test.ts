import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  generateRefreshToken,
  hashSessionToken,
  isAllowedCorsOrigin,
  isAllowedSessionOrigin,
  parseCookieHeader,
  SESSION_COOKIE_NAME,
  shouldUseCrossSiteSecureCookie,
} from './session.ts';

test('generateRefreshToken creates high-entropy tokens whose SHA-256 hashes differ deterministically', () => {
  const tokenA = generateRefreshToken();
  const tokenB = generateRefreshToken();
  assert.ok(tokenA.length >= 40);
  assert.notEqual(tokenA, tokenB);
  assert.equal(hashSessionToken(tokenA), hashSessionToken(tokenA));
  assert.notEqual(hashSessionToken(tokenA), hashSessionToken(tokenB));
  assert.equal(hashSessionToken(tokenA).length, 64);
});

test('parseCookieHeader extracts flowmenu_session cleanly', () => {
  const cookies = parseCookieHeader('other=123; flowmenu_session=abc%2Bdef%3D; theme=dark');
  assert.equal(cookies[SESSION_COOKIE_NAME], 'abc+def=');
  assert.equal(cookies.other, '123');
  assert.deepEqual(parseCookieHeader(undefined), {});
});

test('buildSessionCookieHeader enforces HttpOnly, SameSite=None, Secure, Partitioned for HTTPS/iframe origins', () => {
  const header = buildSessionCookieHeader('secret-token', {
    maxAgeSeconds: 2592000,
    crossSiteSecure: true,
  });
  assert.match(header, /^flowmenu_session=secret-token/);
  assert.match(header, /HttpOnly/);
  assert.match(header, /Secure/);
  assert.match(header, /SameSite=None/);
  assert.match(header, /Partitioned/);
  assert.match(header, /Path=\/api\/auth/);

  const clearHeader = buildClearSessionCookieHeader(true);
  assert.match(clearHeader, /Max-Age=0/);
  assert.match(clearHeader, /HttpOnly/);
  assert.match(clearHeader, /SameSite=None/);
});

test('shouldUseCrossSiteSecureCookie handles HTTPS, Vercel, AI Studio iframes, and local HTTP', () => {
  assert.equal(shouldUseCrossSiteSecureCookie({ isHttps: true }), true);
  assert.equal(
    shouldUseCrossSiteSecureCookie({
      isHttps: false,
      originHeader: 'https://ais-dev-demo.europe-west2.run.app',
    }),
    true,
  );
  assert.equal(
    shouldUseCrossSiteSecureCookie({
      isHttps: false,
      originHeader: 'http://localhost:3000',
      appUrl: 'http://localhost:3000',
    }),
    false,
  );
});

test('isAllowedSessionOrigin allows configured, localhost, and run.app origins while rejecting foreign sites and unconfigured vercel.app hosts', () => {
  assert.equal(
    isAllowedSessionOrigin({
      originOrReferer: 'https://flowmenu-ao.vercel.app/entrar',
      requestOrigin: 'https://flowmenu-ao.vercel.app',
      allowedOrigins: ['https://flowmenu-ao.vercel.app'],
    }),
    true,
  );
  assert.equal(
    isAllowedSessionOrigin({
      originOrReferer: 'https://ais-dev-demo.europe-west2.run.app/entrar',
      requestOrigin: 'https://flowmenu-ao.vercel.app',
      allowedOrigins: ['https://flowmenu-ao.vercel.app'],
    }),
    true,
  );
  assert.equal(
    isAllowedSessionOrigin({
      originOrReferer: 'https://evil-attacker.run.app/entrar',
      requestOrigin: 'https://flowmenu-ao.vercel.app',
      allowedOrigins: ['https://flowmenu-ao.vercel.app'],
    }),
    false,
  );
  assert.equal(
    isAllowedSessionOrigin({
      originOrReferer: 'https://attacker-123.a.run.app',
      requestOrigin: 'https://flowmenu-ao.vercel.app',
      allowedOrigins: ['https://flowmenu-ao.vercel.app'],
    }),
    false,
  );
  assert.equal(
    isAllowedSessionOrigin({
      originOrReferer: 'https://evil-attacker.vercel.app',
      requestOrigin: 'https://flowmenu-ao.vercel.app',
      allowedOrigins: ['https://flowmenu-ao.vercel.app'],
    }),
    false,
  );
  assert.equal(
    isAllowedSessionOrigin({
      originOrReferer: 'https://evil-attacker.example.com',
      requestOrigin: 'https://flowmenu-ao.vercel.app',
      allowedOrigins: ['https://flowmenu-ao.vercel.app'],
    }),
    false,
  );
});

test('isAllowedCorsOrigin enforces strict dev/preview origin patterns even when allowDevOrigins is true', () => {
  assert.equal(
    isAllowedCorsOrigin({
      origin: undefined,
      allowedOrigins: ['https://flowmenu.ao'],
      allowDevOrigins: true,
    }),
    true,
  );
  assert.equal(
    isAllowedCorsOrigin({
      origin: 'http://localhost:3000',
      allowedOrigins: ['https://flowmenu.ao'],
      allowDevOrigins: true,
    }),
    true,
  );
  assert.equal(
    isAllowedCorsOrigin({
      origin: 'https://ais-pre-flowmenu.europe-west2.run.app',
      allowedOrigins: ['https://flowmenu.ao'],
      allowDevOrigins: true,
    }),
    true,
  );
  assert.equal(
    isAllowedCorsOrigin({
      origin: 'https://evil-cors-site.example.com',
      allowedOrigins: ['https://flowmenu.ao'],
      allowDevOrigins: true,
    }),
    false,
  );
  assert.equal(
    isAllowedCorsOrigin({
      origin: 'https://evil-attacker.run.app',
      allowedOrigins: ['https://flowmenu.ao'],
      allowDevOrigins: true,
    }),
    false,
  );
});
