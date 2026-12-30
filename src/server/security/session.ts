import { createHash, randomBytes } from 'node:crypto';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import type { Request, Response } from 'express';

export const SESSION_COOKIE_NAME = 'flowmenu_session';
export const PERSISTENT_SESSION_DAYS = 30;
export const PERSISTENT_SESSION_SECONDS = PERSISTENT_SESSION_DAYS * 24 * 60 * 60;

export function generateRefreshToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashSessionToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) {
    return {};
  }

  const parsed: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    const rawValue = part.slice(eqIndex + 1).trim();
    if (!key) continue;
    try {
      parsed[key] = decodeURIComponent(rawValue);
    } catch {
      parsed[key] = rawValue;
    }
  }
  return parsed;
}

export function shouldUseCrossSiteSecureCookie(options: {
  isHttps: boolean;
  originHeader?: string;
  appUrl?: string;
}): boolean {
  if (options.isHttps) return true;
  if (options.originHeader?.startsWith('https://')) return true;
  if (options.appUrl?.startsWith('https://')) return true;
  return false;
}

export function buildSessionCookieHeader(
  rawToken: string,
  options: { maxAgeSeconds?: number; crossSiteSecure: boolean },
): string {
  const maxAge = Math.max(0, Math.floor(options.maxAgeSeconds ?? PERSISTENT_SESSION_SECONDS));
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    `Max-Age=${maxAge}`,
    'Path=/api/auth',
    'HttpOnly',
  ];

  if (options.crossSiteSecure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }

  return parts.join('; ');
}

export function buildClearSessionCookieHeader(crossSiteSecure: boolean): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    'Path=/api/auth',
    'HttpOnly',
  ];

  if (crossSiteSecure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }

  return parts.join('; ');
}

export function isRequestHttps(req: Request): boolean {
  if (req.secure) return true;
  const forwardedProto = String(req.headers['x-forwarded-proto'] ?? '')
    .split(',')[0]
    ?.trim()
    .toLowerCase();
  return forwardedProto === 'https';
}

export function resolveRequestOrigin(req: Request): string | null {
  const host = req.get('x-forwarded-host') || req.get('host');
  if (!host) return null;
  const proto = isRequestHttps(req) ? 'https' : req.protocol || 'http';
  return `${proto}://${host}`;
}

export function isAllowedSessionOrigin(options: {
  originOrReferer: string | undefined;
  requestOrigin: string | null;
  allowedOrigins: readonly string[];
  allowDevOrigins?: boolean;
}): boolean {
  const allowDev =
    options.allowDevOrigins ??
    (process.env.NODE_ENV !== 'production' || process.env.ALLOW_DEV_ORIGINS === 'true');

  if (!options.originOrReferer) {
    return !options.allowDevOrigins && process.env.NODE_ENV === 'production' ? false : true;
  }

  let parsedOrigin: string;
  try {
    parsedOrigin = new URL(options.originOrReferer).origin;
  } catch {
    return false;
  }

  if (options.requestOrigin && parsedOrigin === options.requestOrigin) {
    return true;
  }

  if (options.allowedOrigins.includes(parsedOrigin)) {
    return true;
  }

  if (allowDev) {
    try {
      const url = new URL(parsedOrigin);
      if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') {
        return true;
      }
      if (
        url.protocol === 'https:' &&
        /^ais-(?:dev|pre)-[a-z0-9-]+\.[a-z0-9-]+\.run\.app$/i.test(url.hostname)
      ) {
        return true;
      }
    } catch {
      return false;
    }
  }

  return false;
}

export function isAllowedCorsOrigin(options: {
  origin: string | undefined;
  allowedOrigins: readonly string[];
  allowDevOrigins?: boolean;
}): boolean {
  if (!options.origin) {
    return true;
  }

  return isAllowedSessionOrigin({
    originOrReferer: options.origin,
    requestOrigin: null,
    allowedOrigins: options.allowedOrigins,
    allowDevOrigins: options.allowDevOrigins,
  });
}

export function verifyCookieCsrf(
  req: Request,
  allowedOrigins: readonly string[],
  allowDevOrigins?: boolean,
): boolean {
  const requestedWith = req.headers['x-requested-with'];
  if (requestedWith !== 'FlowMenu') {
    return false;
  }

  const originOrReferer =
    typeof req.headers.origin === 'string'
      ? req.headers.origin
      : typeof req.headers.referer === 'string'
        ? req.headers.referer
        : undefined;

  if (!originOrReferer && process.env.NODE_ENV === 'production') {
    const fetchSite = String(req.headers['sec-fetch-site'] ?? '').trim().toLowerCase();
    if (fetchSite !== 'same-origin') {
      return false;
    }
    return true;
  }

  return isAllowedSessionOrigin({
    originOrReferer,
    requestOrigin: resolveRequestOrigin(req),
    allowedOrigins,
    allowDevOrigins,
  });
}

export function setPersistentSessionCookie(req: Request, res: Response, rawToken: string, appUrl?: string): void {
  const crossSiteSecure = shouldUseCrossSiteSecureCookie({
    isHttps: isRequestHttps(req),
    originHeader: typeof req.headers.origin === 'string' ? req.headers.origin : undefined,
    appUrl,
  });
  res.setHeader(
    'Set-Cookie',
    buildSessionCookieHeader(rawToken, {
      maxAgeSeconds: PERSISTENT_SESSION_SECONDS,
      crossSiteSecure,
    }),
  );
}

export function clearPersistentSessionCookie(req: Request, res: Response, appUrl?: string): void {
  const crossSiteSecure = shouldUseCrossSiteSecureCookie({
    isHttps: isRequestHttps(req),
    originHeader: typeof req.headers.origin === 'string' ? req.headers.origin : undefined,
    appUrl,
  });
  res.setHeader('Set-Cookie', buildClearSessionCookieHeader(crossSiteSecure));
}

export async function createPersistedUserSession(
  prisma: PrismaClient,
  userId: string,
): Promise<{ rawToken: string; expiresAt: Date }> {
  const rawToken = generateRefreshToken();
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + PERSISTENT_SESSION_SECONDS * 1000);

  // Best-effort cleanup of expired/revoked sessions for this user
  await prisma.userSession
    .deleteMany({
      where: {
        userId,
        OR: [{ expiresAt: { lte: new Date() } }, { revokedAt: { not: null } }],
      },
    })
    .catch(() => {});

  await prisma.userSession.create({
    data: {
      userId,
      tokenHash,
      expiresAt,
    },
  });

  return { rawToken, expiresAt };
}

export async function revokePersistedSessionByRawToken(
  prisma: PrismaClient,
  rawToken: string,
): Promise<void> {
  const tokenHash = hashSessionToken(rawToken);
  await prisma.userSession
    .updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    })
    .catch(() => {});
}
