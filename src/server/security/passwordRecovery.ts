import { createHash, createHmac, randomInt, timingSafeEqual } from 'node:crypto';

export const RECOVERY_PURPOSE = 'PASSWORD_RECOVERY' as const;
export const RECOVERY_CODE_LENGTH = 8;
export const RECOVERY_CODE_TTL_MS = 10 * 60 * 1000;
export const RECOVERY_REQUEST_TTL_MS = 24 * 60 * 60 * 1000;
export const RECOVERY_MIN_INTERVAL_MS = 60 * 1000;
export const RECOVERY_MAX_REQUESTS_PER_HOUR = 3;
export const RECOVERY_MAX_ATTEMPTS = 5;

export const NEUTRAL_RECOVERY_REQUEST_MESSAGE =
  'O seu pedido de recuperação foi registado. Por segurança, contacte o administrador da FlowBusiness através dos canais oficiais para validar a sua identidade e receber o código temporário de 8 dígitos.';

export function generateRecoveryCode(): string {
  return randomInt(0, 100_000_000).toString().padStart(RECOVERY_CODE_LENGTH, '0');
}

export function normalizeRecoveryCode(rawCode: string): string {
  return String(rawCode ?? '').replace(/\s+/g, '');
}

export function isValidRecoveryCodeFormat(rawCode: string): boolean {
  return /^\d{8}$/.test(normalizeRecoveryCode(rawCode));
}

export function hashRecoveryCode(params: {
  code: string;
  userId: string;
  purpose: string;
  secret: string;
}): string {
  const normalizedCode = normalizeRecoveryCode(params.code);
  const material = `flowmenu-recovery-v1|${params.purpose}|${params.userId}|${normalizedCode}`;
  return createHmac('sha256', params.secret).update(material).digest('hex');
}

export function verifyRecoveryCodeHash(params: {
  code: string;
  userId: string;
  purpose: string;
  secret: string;
  storedHash: string | null | undefined;
}): boolean {
  if (!params.storedHash || !isValidRecoveryCodeFormat(params.code)) {
    return false;
  }
  const computed = hashRecoveryCode({
    code: params.code,
    userId: params.userId,
    purpose: params.purpose,
    secret: params.secret,
  });

  const expectedBuf = Buffer.from(params.storedHash, 'utf8');
  const actualBuf = Buffer.from(computed, 'utf8');
  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return timingSafeEqual(expectedBuf, actualBuf);
}

export function hashRecoveryIp(rawIp: string | undefined): string | null {
  const clean = String(rawIp ?? '').trim();
  if (!clean) {
    return null;
  }
  return createHash('sha256').update(`flowmenu-recovery-ip|${clean}`).digest('hex');
}

export function evaluateRecoveryRequestThrottle(params: {
  recentRequestTimestamps: Date[];
  now: Date;
}): { allowed: boolean; reason?: 'COOLDOWN' | 'HOURLY_LIMIT' } {
  const nowMs = params.now.getTime();
  const oneHourAgoMs = nowMs - 60 * 60 * 1000;

  let requestsLastHour = 0;
  for (const ts of params.recentRequestTimestamps) {
    const ms = ts.getTime();
    if (nowMs - ms < RECOVERY_MIN_INTERVAL_MS) {
      return { allowed: false, reason: 'COOLDOWN' };
    }
    if (ms >= oneHourAgoMs) {
      requestsLastHour += 1;
    }
  }

  if (requestsLastHour >= RECOVERY_MAX_REQUESTS_PER_HOUR) {
    return { allowed: false, reason: 'HOURLY_LIMIT' };
  }

  return { allowed: true };
}
