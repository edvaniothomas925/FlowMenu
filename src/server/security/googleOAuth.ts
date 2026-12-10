import { createHmac, createPublicKey, randomBytes, timingSafeEqual, verify as cryptoVerify } from 'node:crypto';
import type { JsonWebKey } from 'node:crypto';

export interface GoogleOAuthStatePayload {
  nonce: string;
  rememberMe: boolean;
  openerOrigin: string;
  iat: number;
  exp: number;
}

export interface GoogleIdTokenClaims {
  sub: string;
  email: string;
  email_verified: boolean;
  name?: string;
  iss: string;
  aud: string;
  exp: number;
  iat?: number;
  nonce?: string;
}

export interface GoogleJwk extends JsonWebKey {
  kid: string;
  kty: string;
  alg?: string;
  use?: string;
}

interface JwksCacheEntry {
  keys: GoogleJwk[];
  expiresAtMs: number;
}

let cachedGoogleJwks: JwksCacheEntry | null = null;

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

function base64UrlDecodeToBuffer(input: string): Buffer {
  const normalized = input.replaceAll('-', '+').replaceAll('_', '/');
  const padding = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padding), 'base64');
}

function base64UrlDecode(input: string): string {
  return base64UrlDecodeToBuffer(input).toString('utf8');
}

const AI_STUDIO_PREVIEW_HOST_REGEX = /^ais-(?:dev|pre)-[a-z0-9-]+\.[a-z0-9-]+\.run\.app$/i;

export function isAiStudioPreviewHostname(hostname: string): boolean {
  return AI_STUDIO_PREVIEW_HOST_REGEX.test(hostname.trim());
}

function isLocalhostUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

export function isTrustedGoogleOrigin(
  candidateOrigin: string | undefined | null,
  allowedOrigins: readonly string[],
  allowDevOrigins: boolean,
): string | null {
  const raw = candidateOrigin?.trim();
  if (!raw) return null;

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const normalized = parsed.origin;
  if (allowedOrigins.includes(normalized)) {
    return normalized;
  }

  if (
    allowDevOrigins &&
    (parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      (parsed.protocol === 'https:' && isAiStudioPreviewHostname(parsed.hostname)))
  ) {
    return normalized;
  }

  return null;
}

export function resolveGoogleRedirectUri(options: {
  explicitRedirectUri?: string | null;
  appUrlEnv?: string;
  fallbackAppUrl: string;
  requestOrigin?: string | null;
  allowDevOrigins?: boolean;
}): string {
  const explicitRedirect = options.explicitRedirectUri?.trim();
  if (
    explicitRedirect &&
    (explicitRedirect.startsWith('https://') ||
      (isLocalhostUrl(explicitRedirect) && explicitRedirect.startsWith('http://')))
  ) {
    return explicitRedirect.replace(/\/+$/, '');
  }

  const allowDev =
    options.allowDevOrigins ??
    (process.env.NODE_ENV !== 'production' || process.env.ALLOW_DEV_ORIGINS === 'true');
  const explicitAppUrl = options.appUrlEnv?.trim();
  const hasValidExplicit =
    Boolean(explicitAppUrl) &&
    (explicitAppUrl!.startsWith('https://') || explicitAppUrl!.startsWith('http://'));

  let baseRaw: string;
  if (hasValidExplicit && !isLocalhostUrl(explicitAppUrl!)) {
    baseRaw = explicitAppUrl!;
  } else if (
    allowDev &&
    options.requestOrigin &&
    (!hasValidExplicit || isLocalhostUrl(explicitAppUrl!))
  ) {
    baseRaw = options.requestOrigin;
  } else if (hasValidExplicit) {
    baseRaw = explicitAppUrl!;
  } else if (allowDev && options.requestOrigin) {
    baseRaw = options.requestOrigin;
  } else {
    baseRaw = options.fallbackAppUrl;
  }

  const cleanBase = baseRaw.replace(/\/+$/, '');
  return `${cleanBase}/api/auth/google/callback`;
}

export function resolveStrictGoogleOAuthContext(options: {
  candidateOrigin: string | undefined;
  requestOrigin: string | null;
  redirectUri: string;
  allowedOrigins: readonly string[];
  allowDevOrigins?: boolean;
}): { openerOrigin: string; redirectOrigin: string } | null {
  const allowDev =
    options.allowDevOrigins ??
    (process.env.NODE_ENV !== 'production' || process.env.ALLOW_DEV_ORIGINS === 'true');

  let redirectOrigin: string;
  try {
    redirectOrigin = new URL(options.redirectUri).origin;
  } catch {
    return null;
  }

  if (!isTrustedGoogleOrigin(redirectOrigin, options.allowedOrigins, allowDev)) {
    return null;
  }

  const rawCandidate = options.candidateOrigin?.trim();
  if (rawCandidate) {
    const trustedCandidate = isTrustedGoogleOrigin(rawCandidate, options.allowedOrigins, allowDev);
    if (!trustedCandidate) {
      return null;
    }
    if (!allowDev && trustedCandidate !== redirectOrigin) {
      return null;
    }
    return { openerOrigin: trustedCandidate, redirectOrigin };
  }

  if (options.requestOrigin) {
    const trustedRequest = isTrustedGoogleOrigin(
      options.requestOrigin,
      options.allowedOrigins,
      allowDev,
    );
    if (!trustedRequest) {
      return null;
    }
    if (!allowDev && trustedRequest !== redirectOrigin) {
      return null;
    }
    return { openerOrigin: trustedRequest, redirectOrigin };
  }

  return { openerOrigin: redirectOrigin, redirectOrigin };
}

export function isAllowedOpenerOrigin(options: {
  candidateOrigin: string | undefined;
  requestOrigin: string | null;
  allowedOrigins: readonly string[];
  allowDevOrigins?: boolean;
}): string | null {
  const allowDev =
    options.allowDevOrigins ??
    (process.env.NODE_ENV !== 'production' || process.env.ALLOW_DEV_ORIGINS === 'true');
  const raw = options.candidateOrigin?.trim();
  const fallback = options.requestOrigin || options.allowedOrigins[0] || null;
  if (!raw) {
    return fallback;
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return fallback;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return fallback;
  }

  const normalized = parsed.origin;
  if (normalized === options.requestOrigin || options.allowedOrigins.includes(normalized)) {
    return normalized;
  }

  if (
    allowDev &&
    (parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      (parsed.protocol === 'https:' && isAiStudioPreviewHostname(parsed.hostname)))
  ) {
    return normalized;
  }

  return fallback;
}

export function createSignedGoogleOAuthState(
  input: { rememberMe: boolean; openerOrigin: string },
  secret: string,
  ttlSeconds = 600,
  nowSeconds = Math.floor(Date.now() / 1000),
): { state: string; nonce: string } {
  const nonce = randomBytes(16).toString('hex');
  const payload: GoogleOAuthStatePayload = {
    nonce,
    rememberMe: Boolean(input.rememberMe),
    openerOrigin: input.openerOrigin,
    iat: nowSeconds,
    exp: nowSeconds + ttlSeconds,
  };
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const signature = base64UrlEncode(createHmac('sha256', secret).update(encoded).digest());
  return { state: `${encoded}.${signature}`, nonce };
}

export function signGoogleOAuthState(
  input: { rememberMe: boolean; openerOrigin: string },
  secret: string,
  ttlSeconds = 600,
  nowSeconds = Math.floor(Date.now() / 1000),
): string {
  return createSignedGoogleOAuthState(input, secret, ttlSeconds, nowSeconds).state;
}

export function verifyGoogleOAuthState(
  state: string,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): GoogleOAuthStatePayload | null {
  const parts = state.split('.');
  if (parts.length !== 2) {
    return null;
  }
  const [encoded, signature] = parts;
  if (!encoded || !signature) {
    return null;
  }

  const expectedSig = base64UrlEncode(createHmac('sha256', secret).update(encoded).digest());
  const actualBuf = Buffer.from(signature);
  const expectedBuf = Buffer.from(expectedSig);
  if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(base64UrlDecode(encoded)) as Partial<GoogleOAuthStatePayload>;
    if (
      typeof payload.nonce !== 'string' ||
      typeof payload.rememberMe !== 'boolean' ||
      typeof payload.openerOrigin !== 'string' ||
      typeof payload.iat !== 'number' ||
      typeof payload.exp !== 'number'
    ) {
      return null;
    }
    if (payload.exp <= nowSeconds) {
      return null;
    }
    return payload as GoogleOAuthStatePayload;
  } catch {
    return null;
  }
}

export function buildGoogleAuthorizationUrl(options: {
  clientId: string;
  redirectUri: string;
  state: string;
  nonce: string;
}): string {
  const params = new URLSearchParams({
    client_id: options.clientId,
    redirect_uri: options.redirectUri,
    response_type: 'id_token',
    scope: 'openid email profile',
    state: options.state,
    nonce: options.nonce,
    prompt: 'select_account',
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export function parseJwtHeader(idToken: string): { alg?: string; kid?: string } | null {
  const parts = idToken.split('.');
  if (parts.length !== 3 || !parts[0]) {
    return null;
  }
  try {
    return JSON.parse(base64UrlDecode(parts[0])) as { alg?: string; kid?: string };
  } catch {
    return null;
  }
}

export function verifySignedGoogleJwtWithJwk(
  idToken: string,
  jwk: GoogleJwk,
  options: {
    expectedAudience: string;
    expectedNonce?: string;
    nowSeconds?: number;
  },
): GoogleIdTokenClaims | null {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    return null;
  }

  const [headerPart, payloadPart, signaturePart] = parts;
  if (!headerPart || !payloadPart || !signaturePart) {
    return null;
  }

  let header: { alg?: string; kid?: string };
  try {
    header = JSON.parse(base64UrlDecode(headerPart)) as { alg?: string; kid?: string };
  } catch {
    return null;
  }

  if (header.alg !== 'RS256' || !header.kid || (jwk.kid && jwk.kid !== header.kid)) {
    return null;
  }

  try {
    const publicKey = createPublicKey({ key: jwk, format: 'jwk' });
    const signatureValid = cryptoVerify(
      'RSA-SHA256',
      Buffer.from(`${headerPart}.${payloadPart}`),
      publicKey,
      base64UrlDecodeToBuffer(signaturePart),
    );
    if (!signatureValid) {
      return null;
    }

    const claims = JSON.parse(base64UrlDecode(payloadPart)) as Partial<GoogleIdTokenClaims>;
    const nowSeconds = options.nowSeconds ?? Math.floor(Date.now() / 1000);

    if (claims.iss !== 'https://accounts.google.com' && claims.iss !== 'accounts.google.com') {
      return null;
    }
    if (claims.aud !== options.expectedAudience) {
      return null;
    }
    if (typeof claims.exp !== 'number' || claims.exp <= nowSeconds) {
      return null;
    }
    if (typeof claims.sub !== 'string' || !claims.sub.trim()) {
      return null;
    }
    if (typeof claims.email !== 'string' || !claims.email.trim() || claims.email_verified !== true) {
      return null;
    }

    if (options.expectedNonce) {
      if (typeof claims.nonce !== 'string') {
        return null;
      }
      const actualNonce = Buffer.from(claims.nonce);
      const expectedNonce = Buffer.from(options.expectedNonce);
      if (
        actualNonce.length !== expectedNonce.length ||
        !timingSafeEqual(actualNonce, expectedNonce)
      ) {
        return null;
      }
    }

    return claims as GoogleIdTokenClaims;
  } catch {
    return null;
  }
}

function parseCacheMaxAgeSeconds(cacheControl: string | null): number {
  if (!cacheControl) return 3600;
  const match = cacheControl.match(/max-age=(\d+)/i);
  if (!match) return 3600;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed > 60 ? Math.min(parsed, 86400) : 3600;
}

async function fetchGoogleJwksKeys(forceRefresh = false): Promise<GoogleJwk[]> {
  const nowMs = Date.now();
  if (!forceRefresh && cachedGoogleJwks && cachedGoogleJwks.expiresAtMs > nowMs) {
    return cachedGoogleJwks.keys;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch('https://www.googleapis.com/oauth2/v3/certs', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`GOOGLE_CERTS_HTTP_${response.status}`);
    }
    const payload = (await response.json()) as { keys?: GoogleJwk[] };
    const keys = Array.isArray(payload.keys) ? payload.keys : [];
    const maxAgeSec = parseCacheMaxAgeSeconds(response.headers.get('cache-control'));
    cachedGoogleJwks = {
      keys,
      expiresAtMs: nowMs + maxAgeSec * 1000,
    };
    return keys;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function verifyGoogleIdToken(
  idToken: string,
  options: {
    expectedClientId: string;
    expectedNonce: string;
  },
): Promise<GoogleIdTokenClaims | null> {
  const header = parseJwtHeader(idToken);
  if (!header?.kid || header.alg !== 'RS256') {
    return null;
  }

  let keys = await fetchGoogleJwksKeys(false);
  let matchingJwk = keys.find((k) => k.kid === header.kid);
  if (!matchingJwk) {
    keys = await fetchGoogleJwksKeys(true);
    matchingJwk = keys.find((k) => k.kid === header.kid);
  }

  if (!matchingJwk) {
    return null;
  }

  return verifySignedGoogleJwtWithJwk(idToken, matchingJwk, {
    expectedAudience: options.expectedClientId,
    expectedNonce: options.expectedNonce,
  });
}

function escapeJsonForInlineScript(value: unknown): string {
  return JSON.stringify(value)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
}

export function renderGoogleFragmentBridgeHtml(options: {
  fallbackOrigin: string;
  allowedOrigins: readonly string[];
  allowDevOrigins?: boolean;
}): { html: string; cspHeader: string } {
  const allowDev =
    options.allowDevOrigins ??
    (process.env.NODE_ENV !== 'production' || process.env.ALLOW_DEV_ORIGINS === 'true');
  const scriptNonce = randomBytes(16).toString('base64');
  const styleNonce = randomBytes(16).toString('base64');
  const serializedFallback = escapeJsonForInlineScript(options.fallbackOrigin);
  const serializedAllowed = escapeJsonForInlineScript(options.allowedOrigins);
  const serializedAllowDev = allowDev ? 'true' : 'false';

  const html = `<!doctype html>
<html lang="pt">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>FlowMenu · Google</title>
  <style nonce="${styleNonce}">
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #F4F6F5;
      color: #0F1F18;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      padding: 20px;
    }
    .card {
      max-width: 380px;
      width: 100%;
      background: #FFFFFF;
      border: 1px solid #DDE4E0;
      border-radius: 14px;
      padding: 24px;
      text-align: center;
    }
    h1 { font-size: 18px; margin: 0 0 8px; color: #0B3B2B; }
    p { font-size: 13px; color: #475850; line-height: 1.5; margin: 0 0 16px; }
    button {
      background: #0B3B2B;
      color: #FFFFFF;
      border: 0;
      border-radius: 8px;
      padding: 10px 16px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <div class="card">
    <h1 id="status-title">A concluir autenticação Google...</h1>
    <p id="status-body">Pode fechar esta janela se não fechar automaticamente.</p>
    <button id="close-btn" type="button">Fechar janela</button>
  </div>
  <script nonce="${scriptNonce}">
    (function () {
      var fallbackOrigin = ${serializedFallback};
      var allowedOrigins = ${serializedAllowed};
      var allowDevOrigins = ${serializedAllowDev};
      var hashRaw = window.location.hash ? window.location.hash.slice(1) : '';
      var searchRaw = window.location.search ? window.location.search.slice(1) : '';
      var hashParams = new URLSearchParams(hashRaw);
      var queryParams = new URLSearchParams(searchRaw);

      try {
        window.history.replaceState(null, '', window.location.pathname);
      } catch (e) {}

      var idToken = hashParams.get('id_token') || '';
      var state = hashParams.get('state') || queryParams.get('state') || '';
      var error = hashParams.get('error') || queryParams.get('error') || '';

      function isAuthorizedOrigin(origin) {
        if (!origin) return false;
        if (allowedOrigins.indexOf(origin) !== -1) return true;
        if (origin === fallbackOrigin && allowedOrigins.indexOf(fallbackOrigin) !== -1) return true;
        try {
          var u = new URL(origin);
          if (allowDevOrigins && (
            u.hostname === 'localhost' ||
            u.hostname === '127.0.0.1' ||
            (u.protocol === 'https:' && /^ais-(?:dev|pre)-[a-z0-9-]+\.[a-z0-9-]+\.run\.app$/i.test(u.hostname))
          )) {
            return true;
          }
        } catch (e) {}
        return false;
      }

      function resolveTargetOrigin() {
        if (state && state.indexOf('.') > 0) {
          try {
            var encodedPayload = state.split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
            var pad = (4 - (encodedPayload.length % 4)) % 4;
            var decoded = JSON.parse(atob(encodedPayload + '='.repeat(pad)));
            if (decoded && typeof decoded.openerOrigin === 'string') {
              var u = new URL(decoded.openerOrigin);
              if (isAuthorizedOrigin(u.origin)) {
                return u.origin;
              }
            }
          } catch (e) {}
          return null;
        }
        return isAuthorizedOrigin(window.location.origin) ? window.location.origin : null;
      }

      var targetOrigin = resolveTargetOrigin();
      var titleEl = document.getElementById('status-title');
      var bodyEl = document.getElementById('status-body');

      var payload;
      if (!targetOrigin) {
        if (titleEl) titleEl.textContent = 'Origem não autorizada';
        if (bodyEl) bodyEl.textContent = 'A origem da janela de autenticação não corresponde ao domínio autorizado.';
        payload = {
          type: 'FLOWMENU_GOOGLE_AUTH_ERROR',
          message: 'Origem de retorno não autorizada.'
        };
      } else if (error) {
        if (titleEl) titleEl.textContent = 'Autenticação cancelada';
        if (bodyEl) {
          bodyEl.textContent =
            error === 'access_denied'
              ? 'Cancelou a autorização com a sua conta Google.'
              : 'A Google devolveu um erro durante a autenticação.';
        }
        payload = {
          type: 'FLOWMENU_GOOGLE_AUTH_ERROR',
          message: bodyEl ? bodyEl.textContent : 'Erro na autenticação Google.'
        };
      } else if (idToken && state) {
        if (titleEl) titleEl.textContent = 'Conta Google confirmada';
        if (bodyEl) bodyEl.textContent = 'A validar acesso seguro no FlowMenu...';
        payload = {
          type: 'FLOWMENU_GOOGLE_ID_TOKEN',
          idToken: idToken,
          state: state
        };
      } else {
        if (titleEl) titleEl.textContent = 'Resposta incompleta';
        if (bodyEl) bodyEl.textContent = 'Não foi possível receber o token Google. Tente novamente.';
        payload = {
          type: 'FLOWMENU_GOOGLE_AUTH_ERROR',
          message: 'Não foi possível receber o token de sessão da Google.'
        };
      }

      try {
        if (targetOrigin && window.opener && !window.opener.closed) {
          window.opener.postMessage(payload, targetOrigin);
        }
      } catch (e) {}

      var btn = document.getElementById('close-btn');
      if (btn) {
        btn.addEventListener('click', function () {
          window.close();
        });
      }

      if (payload.type === 'FLOWMENU_GOOGLE_ID_TOKEN') {
        setTimeout(function () {
          window.close();
        }, 250);
      }
    })();
  </script>
</body>
</html>`;

  const cspHeader = `default-src 'none'; script-src 'nonce-${scriptNonce}'; style-src 'nonce-${styleNonce}'; base-uri 'none'; form-action 'none'`;
  return { html, cspHeader };
}
