import type { NextFunction, Request, Response } from 'express';

interface RateBucket {
  count: number;
  resetAt: number;
}

const MAX_RATE_BUCKETS = 10000;

export function getClientIp(req: Request): string {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function evictOverflow<T extends { resetAt?: number; expiresAt?: number; blockedUntil?: number }>(
  buckets: Map<string, T>,
  now: number,
) {
  if (buckets.size < MAX_RATE_BUCKETS) return;
  for (const [bucketKey, bucket] of buckets.entries()) {
    const expiry = Math.max(bucket.resetAt ?? 0, bucket.expiresAt ?? 0, bucket.blockedUntil ?? 0);
    if (expiry <= now) {
      buckets.delete(bucketKey);
    }
  }
  while (buckets.size >= MAX_RATE_BUCKETS) {
    const oldestKey = buckets.keys().next().value;
    if (!oldestKey) break;
    buckets.delete(oldestKey);
  }
}

export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  message: string;
  keyPrefix?: string;
  keyGenerator?: (req: Request) => string;
}) {
  const buckets = new Map<string, RateBucket>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const clientIp = getClientIp(req);
    const scope = options.keyPrefix ?? req.path;
    const identity = options.keyGenerator ? options.keyGenerator(req) : clientIp;
    const key = `${identity}:${scope}`;

    evictOverflow(buckets, now);

    const existing = buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      const resetAt = now + options.windowMs;
      buckets.set(key, { count: 1, resetAt });
      res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, options.maxRequests - 1)));
      next();
      return;
    }

    if (existing.count >= options.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
      res.setHeader('X-RateLimit-Remaining', '0');
      res.status(429).json({
        error: 'RATE_LIMITED',
        message: options.message,
      });
      return;
    }

    existing.count += 1;
    res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, options.maxRequests - existing.count)));
    next();
  };
}

interface FailureBucket {
  failures: number;
  expiresAt: number;
  blockedUntil: number;
}

export interface BruteForceCheckResult {
  allowed: boolean;
  locked: boolean;
  retryAfterSec: number;
  remainingAttempts: number;
}

export function formatWaitDurationPt(retryAfterSec: number): string {
  if (retryAfterSec < 60) {
    return `${retryAfterSec} segundo${retryAfterSec === 1 ? '' : 's'}`;
  }
  const minutes = Math.ceil(retryAfterSec / 60);
  return `${minutes} minuto${minutes === 1 ? '' : 's'}`;
}

export function createBruteForceGuard(options: {
  windowMs: number;
  blockDurationMs: number;
  maxFailuresPerTarget: number;
  maxFailuresPerIp: number;
  keyPrefix: string;
  lockoutMessagePrefix: string;
}) {
  const buckets = new Map<string, FailureBucket>();

  function getActiveBucket(key: string, now: number): FailureBucket | null {
    const bucket = buckets.get(key);
    if (!bucket) return null;
    if (bucket.blockedUntil > now) return bucket;
    if (bucket.expiresAt <= now) {
      buckets.delete(key);
      return null;
    }
    return bucket;
  }

  function resolveKeys(req: Request, targetKey?: string): {
    ipKey: string;
    targetKeyFull: string | null;
    pairKey: string | null;
  } {
    const ip = getClientIp(req);
    const normalizedTarget = targetKey?.trim().toLowerCase() || null;
    return {
      ipKey: `${options.keyPrefix}:ip:${ip}`,
      targetKeyFull: normalizedTarget ? `${options.keyPrefix}:target:${normalizedTarget}` : null,
      pairKey: normalizedTarget ? `${options.keyPrefix}:pair:${ip}:${normalizedTarget}` : null,
    };
  }

  function inspectStatus(req: Request, targetKey?: string, now = Date.now()): BruteForceCheckResult {
    const { ipKey, targetKeyFull, pairKey } = resolveKeys(req, targetKey);
    const ipBucket = getActiveBucket(ipKey, now);
    const targetBucket = targetKeyFull ? getActiveBucket(targetKeyFull, now) : null;
    const pairBucket = pairKey ? getActiveBucket(pairKey, now) : null;

    const maxBlockedUntil = Math.max(
      ipBucket?.blockedUntil ?? 0,
      targetBucket?.blockedUntil ?? 0,
      pairBucket?.blockedUntil ?? 0,
    );

    const ipRemaining = Math.max(0, options.maxFailuresPerIp - (ipBucket?.failures ?? 0));
    const targetRemaining = targetKeyFull
      ? Math.max(
          0,
          options.maxFailuresPerTarget -
            Math.max(targetBucket?.failures ?? 0, pairBucket?.failures ?? 0),
        )
      : ipRemaining;
    const remainingAttempts = Math.min(ipRemaining, targetRemaining);

    if (maxBlockedUntil > now) {
      return {
        allowed: false,
        locked: true,
        retryAfterSec: Math.max(1, Math.ceil((maxBlockedUntil - now) / 1000)),
        remainingAttempts: 0,
      };
    }

    return {
      allowed: true,
      locked: false,
      retryAfterSec: 0,
      remainingAttempts,
    };
  }

  function applyBlockHeaders(res: Response, retryAfterSec: number) {
    res.setHeader('Retry-After', String(retryAfterSec));
    res.setHeader('X-RateLimit-Limit', String(options.maxFailuresPerTarget));
    res.setHeader('X-RateLimit-Remaining', '0');
  }

  function sendLockoutResponse(res: Response, retryAfterSec: number) {
    applyBlockHeaders(res, retryAfterSec);
    res.status(429).json({
      error: 'RATE_LIMITED',
      message: `${options.lockoutMessagePrefix} Aguarde ${formatWaitDurationPt(retryAfterSec)} antes de tentar novamente.`,
    });
  }

  function bumpBucket(key: string, maxFailures: number, now: number) {
    evictOverflow(buckets, now);
    const existing = getActiveBucket(key, now);
    if (!existing) {
      const failures = 1;
      buckets.set(key, {
        failures,
        expiresAt: now + options.windowMs,
        blockedUntil: failures >= maxFailures ? now + options.blockDurationMs : 0,
      });
      return;
    }

    existing.failures += 1;
    existing.expiresAt = now + options.windowMs;
    if (existing.failures >= maxFailures) {
      existing.blockedUntil = Math.max(existing.blockedUntil, now + options.blockDurationMs);
    }
  }

  return {
    check(req: Request, res: Response, targetKey?: string, now = Date.now()): boolean {
      const status = inspectStatus(req, targetKey, now);
      if (!status.allowed) {
        sendLockoutResponse(res, status.retryAfterSec);
        return false;
      }
      return true;
    },

    recordFailure(req: Request, targetKey?: string, now = Date.now()): BruteForceCheckResult {
      const { ipKey, targetKeyFull, pairKey } = resolveKeys(req, targetKey);
      bumpBucket(ipKey, options.maxFailuresPerIp, now);
      if (targetKeyFull) {
        bumpBucket(targetKeyFull, options.maxFailuresPerTarget, now);
      }
      if (pairKey) {
        bumpBucket(pairKey, options.maxFailuresPerTarget, now);
      }
      return inspectStatus(req, targetKey, now);
    },

    recordSuccess(req: Request, targetKey?: string): void {
      const { targetKeyFull, pairKey } = resolveKeys(req, targetKey);
      if (targetKeyFull) buckets.delete(targetKeyFull);
      if (pairKey) buckets.delete(pairKey);
    },

    sendLockoutResponse,
    inspectStatus,
  };
}

