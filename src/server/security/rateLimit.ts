import type { NextFunction, Request, Response } from 'express';
import { parseServerEnv } from '../config/env.ts';
import { getPrismaClient } from '../db/prisma.ts';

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

interface DistributedBucketRow {
  count: number;
  reset_at: Date;
  blocked_until: Date | null;
}

declare global {
  var _flowmenuRateLimitTableStatus: { ready: boolean; checkedAt: number } | undefined;
  var _flowmenuRateLimitTableProbePromise: Promise<boolean> | undefined;
}

const RATE_LIMIT_RECHECK_MS = 30_000;

async function resolveDistributedPrisma() {
  const env = parseServerEnv(process.env);
  if (!env.databaseConfigured || env.nodeEnv === 'test') {
    return null;
  }

  const prisma = getPrismaClient();
  const cached = globalThis._flowmenuRateLimitTableStatus;
  if (cached?.ready) {
    return prisma;
  }
  if (cached && !cached.ready && Date.now() - cached.checkedAt < RATE_LIMIT_RECHECK_MS) {
    return null;
  }

  if (!globalThis._flowmenuRateLimitTableProbePromise) {
    globalThis._flowmenuRateLimitTableProbePromise = prisma
      .$queryRaw<Array<{ reg: string | null }>>`
        SELECT to_regclass('public.rate_limit_buckets')::text AS reg
      `
      .then((rows) => {
        const ready = Boolean(rows[0]?.reg);
        globalThis._flowmenuRateLimitTableStatus = { ready, checkedAt: Date.now() };
        return ready;
      })
      .catch(() => {
        globalThis._flowmenuRateLimitTableStatus = { ready: false, checkedAt: Date.now() };
        return false;
      })
      .finally(() => {
        globalThis._flowmenuRateLimitTableProbePromise = undefined;
      });
  }

  const ready = await globalThis._flowmenuRateLimitTableProbePromise;
  return ready ? prisma : null;
}

function markDistributedTableUnavailable() {
  globalThis._flowmenuRateLimitTableStatus = { ready: false, checkedAt: Date.now() };
}

export function createDistributedRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  message: string;
  keyPrefix?: string;
  keyGenerator?: (req: Request) => string;
}) {
  const memoryFallback = createRateLimiter(options);

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const prisma = await resolveDistributedPrisma();
    if (!prisma) {
      memoryFallback(req, res, next);
      return;
    }

    const nowMs = Date.now();
    const clientIp = getClientIp(req);
    const scope = options.keyPrefix ?? req.path;
    const identity = options.keyGenerator ? options.keyGenerator(req) : clientIp;
    const key = `rl:${identity}:${scope}`;
    const resetAt = new Date(nowMs + options.windowMs);

    try {
      const rows = await prisma.$queryRaw<DistributedBucketRow[]>`
        INSERT INTO "rate_limit_buckets" ("key", "count", "reset_at", "blocked_until", "updated_at")
        VALUES (${key}, 1, ${resetAt}, NULL, CURRENT_TIMESTAMP)
        ON CONFLICT ("key") DO UPDATE SET
          "count" = CASE
            WHEN "rate_limit_buckets"."reset_at" <= CURRENT_TIMESTAMP THEN 1
            ELSE "rate_limit_buckets"."count" + 1
          END,
          "reset_at" = CASE
            WHEN "rate_limit_buckets"."reset_at" <= CURRENT_TIMESTAMP THEN ${resetAt}
            ELSE "rate_limit_buckets"."reset_at"
          END,
          "updated_at" = CURRENT_TIMESTAMP
        RETURNING "count", "reset_at", "blocked_until"
      `;

      const row = rows[0];
      if (!row) {
        memoryFallback(req, res, next);
        return;
      }

      if (Math.random() < 0.02) {
        void prisma.$executeRaw`
          DELETE FROM "rate_limit_buckets"
          WHERE "reset_at" <= CURRENT_TIMESTAMP
            AND ("blocked_until" IS NULL OR "blocked_until" <= CURRENT_TIMESTAMP)
        `.catch(() => {});
      }

      res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
      if (row.count > options.maxRequests) {
        const retryAfterSec = Math.max(
          1,
          Math.ceil((new Date(row.reset_at).getTime() - nowMs) / 1000),
        );
        res.setHeader('Retry-After', String(retryAfterSec));
        res.setHeader('X-RateLimit-Remaining', '0');
        res.status(429).json({
          error: 'RATE_LIMITED',
          message: options.message,
        });
        return;
      }

      res.setHeader(
        'X-RateLimit-Remaining',
        String(Math.max(0, options.maxRequests - row.count)),
      );
      next();
    } catch {
      markDistributedTableUnavailable();
      memoryFallback(req, res, next);
    }
  };
}

export function createDistributedBruteForceGuard(options: {
  windowMs: number;
  blockDurationMs: number;
  maxFailuresPerTarget: number;
  maxFailuresPerIp: number;
  keyPrefix: string;
  lockoutMessagePrefix: string;
}) {
  const memoryFallback = createBruteForceGuard(options);

  function resolveKeys(req: Request, targetKey?: string): {
    ipKey: string;
    targetKeyFull: string | null;
    pairKey: string | null;
  } {
    const ip = getClientIp(req);
    const normalizedTarget = targetKey?.trim().toLowerCase() || null;
    return {
      ipKey: `bf:${options.keyPrefix}:ip:${ip}`,
      targetKeyFull: normalizedTarget ? `bf:${options.keyPrefix}:target:${normalizedTarget}` : null,
      pairKey: normalizedTarget ? `bf:${options.keyPrefix}:pair:${ip}:${normalizedTarget}` : null,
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

  return {
    async check(req: Request, res: Response, targetKey?: string): Promise<boolean> {
      const prisma = await resolveDistributedPrisma();
      if (!prisma) {
        return memoryFallback.check(req, res, targetKey);
      }

      const { ipKey, targetKeyFull, pairKey } = resolveKeys(req, targetKey);
      const keys = [ipKey, targetKeyFull, pairKey].filter((k): k is string => Boolean(k));
      const nowMs = Date.now();

      try {
        const rows = await prisma.$queryRaw<Array<{ key: string; count: number; reset_at: Date; blocked_until: Date | null }>>`
          SELECT "key", "count", "reset_at", "blocked_until"
          FROM "rate_limit_buckets"
          WHERE "key" = ANY(${keys}::text[])
        `;

        let maxBlockedUntilMs = 0;
        for (const row of rows) {
          if (row.blocked_until) {
            maxBlockedUntilMs = Math.max(maxBlockedUntilMs, new Date(row.blocked_until).getTime());
          }
        }

        if (maxBlockedUntilMs > nowMs) {
          const retryAfterSec = Math.max(1, Math.ceil((maxBlockedUntilMs - nowMs) / 1000));
          sendLockoutResponse(res, retryAfterSec);
          return false;
        }
        return true;
      } catch {
        markDistributedTableUnavailable();
        return memoryFallback.check(req, res, targetKey);
      }
    },

    async recordFailure(req: Request, targetKey?: string): Promise<BruteForceCheckResult> {
      const prisma = await resolveDistributedPrisma();
      if (!prisma) {
        return memoryFallback.recordFailure(req, targetKey);
      }

      const { ipKey, targetKeyFull, pairKey } = resolveKeys(req, targetKey);
      const nowMs = Date.now();
      const resetAt = new Date(nowMs + options.windowMs);
      const blockedUntil = new Date(nowMs + options.blockDurationMs);

      const bumpDb = async (key: string, maxFailures: number) => {
        const rows = await prisma.$queryRaw<DistributedBucketRow[]>`
          INSERT INTO "rate_limit_buckets" ("key", "count", "reset_at", "blocked_until", "updated_at")
          VALUES (
            ${key},
            1,
            ${resetAt}::timestamp,
            CASE WHEN 1 >= ${maxFailures} THEN ${blockedUntil}::timestamp ELSE NULL::timestamp END,
            CURRENT_TIMESTAMP
          )
          ON CONFLICT ("key") DO UPDATE SET
            "count" = CASE
              WHEN "rate_limit_buckets"."reset_at" <= CURRENT_TIMESTAMP
                AND ("rate_limit_buckets"."blocked_until" IS NULL OR "rate_limit_buckets"."blocked_until" <= CURRENT_TIMESTAMP)
              THEN 1
              ELSE "rate_limit_buckets"."count" + 1
            END,
            "reset_at" = ${resetAt}::timestamp,
            "blocked_until" = CASE
              WHEN (
                CASE
                  WHEN "rate_limit_buckets"."reset_at" <= CURRENT_TIMESTAMP
                    AND ("rate_limit_buckets"."blocked_until" IS NULL OR "rate_limit_buckets"."blocked_until" <= CURRENT_TIMESTAMP)
                  THEN 1
                  ELSE "rate_limit_buckets"."count" + 1
                END
              ) >= ${maxFailures}
              THEN GREATEST(COALESCE("rate_limit_buckets"."blocked_until", ${blockedUntil}::timestamp), ${blockedUntil}::timestamp)
              ELSE "rate_limit_buckets"."blocked_until"
            END,
            "updated_at" = CURRENT_TIMESTAMP
          RETURNING "count", "reset_at", "blocked_until"
        `;
        return rows[0];
      };

      try {
        const ipRow = await bumpDb(ipKey, options.maxFailuresPerIp);
        const targetRow = targetKeyFull ? await bumpDb(targetKeyFull, options.maxFailuresPerTarget) : null;
        const pairRow = pairKey ? await bumpDb(pairKey, options.maxFailuresPerTarget) : null;

        const maxBlockedMs = Math.max(
          ipRow?.blocked_until ? new Date(ipRow.blocked_until).getTime() : 0,
          targetRow?.blocked_until ? new Date(targetRow.blocked_until).getTime() : 0,
          pairRow?.blocked_until ? new Date(pairRow.blocked_until).getTime() : 0,
        );
        const ipRemaining = Math.max(0, options.maxFailuresPerIp - (ipRow?.count ?? 0));
        const targetRemaining = targetKeyFull
          ? Math.max(0, options.maxFailuresPerTarget - Math.max(targetRow?.count ?? 0, pairRow?.count ?? 0))
          : ipRemaining;
        const remainingAttempts = Math.min(ipRemaining, targetRemaining);

        if (maxBlockedMs > nowMs) {
          return {
            allowed: false,
            locked: true,
            retryAfterSec: Math.max(1, Math.ceil((maxBlockedMs - nowMs) / 1000)),
            remainingAttempts: 0,
          };
        }

        return {
          allowed: true,
          locked: false,
          retryAfterSec: 0,
          remainingAttempts,
        };
      } catch {
        markDistributedTableUnavailable();
        return memoryFallback.recordFailure(req, targetKey);
      }
    },

    async recordSuccess(req: Request, targetKey?: string): Promise<void> {
      memoryFallback.recordSuccess(req, targetKey);
      const prisma = await resolveDistributedPrisma();
      if (!prisma) return;
      const { targetKeyFull, pairKey } = resolveKeys(req, targetKey);
      const keys = [targetKeyFull, pairKey].filter((k): k is string => Boolean(k));
      if (keys.length === 0) return;
      await prisma.$executeRaw`
        DELETE FROM "rate_limit_buckets" WHERE "key" = ANY(${keys}::text[])
      `.catch(() => {});
    },

    sendLockoutResponse,
  };
}

