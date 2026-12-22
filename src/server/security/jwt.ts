import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { PrismaClient } from '../../generated/prisma/client.ts';

export type GlobalRoleValue = 'USER' | 'SUPER_ADMIN';

export interface AccessTokenPayload {
  sub: string;
  email: string;
  role: GlobalRoleValue;
  jti: string;
  iat: number;
  exp: number;
}

const MAX_REVOKED_CACHE = 5000;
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
  while (revokedTokenIds.size >= MAX_REVOKED_CACHE) {
    const oldestKey = revokedTokenIds.keys().next().value;
    if (!oldestKey) break;
    revokedTokenIds.delete(oldestKey);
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

export async function revokeTokenPersisted(
  jti: string,
  expSeconds: number,
  prisma?: PrismaClient,
): Promise<void> {
  revokeTokenId(jti, expSeconds);
  if (!prisma) return;

  const expiresAt = new Date(expSeconds * 1000);
  const insertRow = async () => {
    await prisma.$executeRaw`
      DELETE FROM "revoked_tokens" WHERE "expires_at" <= CURRENT_TIMESTAMP
    `;
    await prisma.$executeRaw`
      INSERT INTO "revoked_tokens" ("jti", "expires_at")
      VALUES (${jti}, ${expiresAt})
      ON CONFLICT ("jti") DO UPDATE SET "expires_at" = EXCLUDED."expires_at"
    `;
  };

  try {
    await insertRow();
  } catch {
    if (process.env.NODE_ENV === 'production') {
      return;
    }
    try {
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "revoked_tokens" (
          "jti" TEXT NOT NULL,
          "expires_at" TIMESTAMP(3) NOT NULL,
          "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT "revoked_tokens_pkey" PRIMARY KEY ("jti")
        )
      `);
      await insertRow();
    } catch {
      // Fallback already cached in memory
    }
  }
}

export async function isTokenRevokedPersisted(
  jti: string,
  prisma?: PrismaClient,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  if (isTokenRevoked(jti, nowSeconds)) {
    return true;
  }
  if (!prisma) {
    return false;
  }

  try {
    const rows = await prisma.$queryRaw<Array<{ expires_at: Date }>>`
      SELECT "expires_at" FROM "revoked_tokens" WHERE "jti" = ${jti} LIMIT 1
    `;
    const row = rows[0];
    if (!row) {
      return false;
    }
    const expSeconds = Math.floor(new Date(row.expires_at).getTime() / 1000);
    if (expSeconds <= nowSeconds) {
      return false;
    }
    revokeTokenId(jti, expSeconds);
    return true;
  } catch {
    return false;
  }
}

export async function consumeOneTimeNoncePersisted(
  key: string,
  expSeconds: number,
  prisma?: PrismaClient,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  if (!key || expSeconds <= nowSeconds) {
    return false;
  }

  if (isTokenRevoked(key, nowSeconds)) {
    return false;
  }

  if (!prisma) {
    revokeTokenId(key, expSeconds);
    return true;
  }

  const expiresAt = new Date(expSeconds * 1000);
  const tryAtomicConsume = async (): Promise<boolean> => {
    await prisma.$executeRaw`
      DELETE FROM "revoked_tokens" WHERE "expires_at" <= CURRENT_TIMESTAMP
    `;
    const inserted = await prisma.$queryRaw<Array<{ jti: string }>>`
      INSERT INTO "revoked_tokens" ("jti", "expires_at")
      VALUES (${key}, ${expiresAt})
      ON CONFLICT ("jti") DO NOTHING
      RETURNING "jti"
    `;
    return inserted.length > 0;
  };

  let firstUse: boolean;
  try {
    firstUse = await tryAtomicConsume();
  } catch {
    if (process.env.NODE_ENV !== 'production') {
      try {
        await prisma.$executeRawUnsafe(`
          CREATE TABLE IF NOT EXISTS "revoked_tokens" (
            "jti" TEXT NOT NULL,
            "expires_at" TIMESTAMP(3) NOT NULL,
            "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT "revoked_tokens_pkey" PRIMARY KEY ("jti")
          )
        `);
        firstUse = await tryAtomicConsume();
      } catch {
        if (isTokenRevoked(key, nowSeconds)) {
          return false;
        }
        revokeTokenId(key, expSeconds);
        return true;
      }
    } else {
      return false;
    }
  }

  if (firstUse) {
    revokeTokenId(key, expSeconds);
  }
  return firstUse;
}
