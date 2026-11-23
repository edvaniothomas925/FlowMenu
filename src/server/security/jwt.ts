import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

export type GlobalRoleValue = 'USER' | 'SUPER_ADMIN';

export interface AccessTokenPayload {
  sub: string;
  email: string;
  role: GlobalRoleValue;
  jti: string;
  iat: number;
  exp: number;
}

const revokedTokenIds = new Map<string, number>();

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

function base64UrlDecode(input: string): string {
  const normalized = input.replaceAll('-', '+').replaceAll('_', '/');
  const padding = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padding), 'base64').toString('utf8');
}

function signData(data: string, secret: string): string {
  return base64UrlEncode(createHmac('sha256', secret).update(data).digest());
}

export function signAccessToken(
  input: { userId: string; email: string; role: GlobalRoleValue },
  secret: string,
  ttlSeconds = 60 * 60 * 12,
  nowSeconds = Math.floor(Date.now() / 1000),
): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload: AccessTokenPayload = {
    sub: input.userId,
    email: input.email,
    role: input.role,
    jti: randomUUID(),
    iat: nowSeconds,
    exp: nowSeconds + ttlSeconds,
  };
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signature = signData(`${header}.${encodedPayload}`, secret);
  return `${header}.${encodedPayload}.${signature}`;
}

export function verifyAccessToken(
  token: string,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): AccessTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) {
    return null;
  }

  const [header, payloadPart, signature] = parts;
  if (!header || !payloadPart || !signature) {
    return null;
  }

  const expectedSignature = signData(`${header}.${payloadPart}`, secret);
  const actualBuf = Buffer.from(signature);
  const expectedBuf = Buffer.from(expectedSignature);

  if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsedHeader = JSON.parse(base64UrlDecode(header)) as { alg?: string; typ?: string };
    if (parsedHeader.alg !== 'HS256' || parsedHeader.typ !== 'JWT') {
      return null;
    }

    const payload = JSON.parse(base64UrlDecode(payloadPart)) as Partial<AccessTokenPayload>;
    if (
      typeof payload.sub !== 'string' ||
      typeof payload.email !== 'string' ||
      (payload.role !== 'USER' && payload.role !== 'SUPER_ADMIN') ||
      typeof payload.jti !== 'string' ||
      typeof payload.iat !== 'number' ||
      typeof payload.exp !== 'number'
    ) {
      return null;
    }

    if (payload.exp <= nowSeconds) {
      return null;
    }

    if (isTokenRevoked(payload.jti, nowSeconds)) {
      return null;
    }

    return payload as AccessTokenPayload;
  } catch {
    return null;
  }
}

export function revokeTokenId(jti: string, expSeconds: number): void {
  const nowSeconds = Math.floor(Date.now() / 1000);
  for (const [id, exp] of revokedTokenIds.entries()) {
    if (exp <= nowSeconds) {
      revokedTokenIds.delete(id);
    }
  }
  revokedTokenIds.set(jti, expSeconds);
}

export function isTokenRevoked(jti: string, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  const exp = revokedTokenIds.get(jti);
  if (exp === undefined) {
    return false;
  }
  if (exp <= nowSeconds) {
    revokedTokenIds.delete(jti);
    return false;
  }
  return true;
}
