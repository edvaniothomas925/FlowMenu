import type { PasswordRecoveryStatus, PrismaClient } from '../../generated/prisma/client.ts';
import { hashPassword } from '../security/password.ts';
import {
  evaluateRecoveryRequestThrottle,
  generateRecoveryCode,
  hashRecoveryCode,
  hashRecoveryIp,
  NEUTRAL_RECOVERY_REQUEST_MESSAGE,
  RECOVERY_CODE_TTL_MS,
  RECOVERY_MAX_ATTEMPTS,
  RECOVERY_PURPOSE,
  RECOVERY_REQUEST_TTL_MS,
  verifyRecoveryCodeHash,
} from '../security/passwordRecovery.ts';
import { recordAuditLogStrict } from './auditLog.ts';

export const ALLOWED_RECOVERY_STATUSES = [
  'PENDING',
  'APPROVED',
  'REJECTED',
  'USED',
  'INVALIDATED',
  'EXPIRED',
] as const;

export function parseRecoveryStatusFilter(raw: unknown): PasswordRecoveryStatus | undefined {
  if (typeof raw !== 'string') return undefined;
  const normalized = raw.trim().toUpperCase();
  if ((ALLOWED_RECOVERY_STATUSES as readonly string[]).includes(normalized)) {
    return normalized as PasswordRecoveryStatus;
  }
  return undefined;
}

export async function requestPasswordRecovery(
  prisma: PrismaClient,
  input: {
    email: string;
    clientIp?: string;
    now?: Date;
  },
): Promise<{
  requested: true;
  message: string;
  created: boolean;
  throttled: boolean;
}> {
  const now = input.now ?? new Date();
  const normalizedEmail = input.email.trim().toLowerCase();

  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: {
      id: true,
      email: true,
      isActive: true,
    },
  });

  if (!user || !user.isActive) {
    return {
      requested: true,
      message: NEUTRAL_RECOVERY_REQUEST_MESSAGE,
      created: false,
      throttled: false,
    };
  }

  // Serialize all recovery requests for this user. The transaction-scoped
  // advisory lock prevents concurrent requests from bypassing the 60s/3h limits.
  const outcome = await prisma.$transaction(async (tx) => {
    await tx.$queryRawUnsafe(
      'WITH lock_acquired AS MATERIALIZED (SELECT pg_advisory_xact_lock(hashtextextended($1, 0))) SELECT 1::integer AS locked FROM lock_acquired',
      'flowmenu:password-recovery:' + user.id,
    );

    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);
    const recentRequests = await tx.passwordResetToken.findMany({
      where: {
        userId: user.id,
        purpose: RECOVERY_PURPOSE,
        createdAt: { gte: oneHourAgo },
      },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });

    const throttle = evaluateRecoveryRequestThrottle({
      recentRequestTimestamps: recentRequests.map((item) => item.createdAt),
      now,
    });

    if (!throttle.allowed) {
      return { created: false, throttled: true };
    }

    const requestExpiresAt = new Date(now.getTime() + RECOVERY_REQUEST_TTL_MS);
    const created = await tx.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: null,
        purpose: RECOVERY_PURPOSE,
        status: 'PENDING',
        attemptsCount: 0,
        maxAttempts: RECOVERY_MAX_ATTEMPTS,
        requestIpHash: hashRecoveryIp(input.clientIp),
        createdAt: now,
        expiresAt: requestExpiresAt,
      },
      select: { id: true },
    });

    await recordAuditLogStrict(tx, {
      actorUserId: user.id,
      actorEmail: user.email,
      action: 'PASSWORD_RECOVERY_REQUESTED',
      entityType: 'PASSWORD_RECOVERY',
      entityId: created.id,
      metadata: {
        purpose: RECOVERY_PURPOSE,
        status: 'PENDING',
      },
    });

    return { created: true, throttled: false };
  }, { maxWait: 15_000, timeout: 30_000 });

  return {
    requested: true,
    message: NEUTRAL_RECOVERY_REQUEST_MESSAGE,
    created: outcome.created,
    throttled: outcome.throttled,
  };
}

export async function listPasswordRecoveries(
  prisma: PrismaClient,
  input: {
    status?: PasswordRecoveryStatus;
    limit: number;
    offset: number;
  },
) {
  const where = input.status ? { status: input.status } : undefined;
  const [total, requests] = await Promise.all([
    prisma.passwordResetToken.count({ where }),
    prisma.passwordResetToken.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }],
      take: input.limit,
      skip: input.offset,
      select: {
        id: true,
        status: true,
        purpose: true,
        attemptsCount: true,
        maxAttempts: true,
        expiresAt: true,
        issuedAt: true,
        reviewedAt: true,
        reviewedByUserId: true,
        rejectionReason: true,
        usedAt: true,
        createdAt: true,
        updatedAt: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            isActive: true,
          },
        },
      },
    }),
  ]);

  return {
    requests,
    pagination: {
      total,
      limit: input.limit,
      offset: input.offset,
      hasMore: input.offset + requests.length < total,
    },
  };
}

export type ApproveRecoveryResult =
  | {
      ok: true;
      requestId: string;
      userId: string;
      email: string;
      recoveryCode: string;
      expiresAt: Date;
      issuedAt: Date;
      status: 'APPROVED';
    }
  | {
      error: 'NOT_FOUND' | 'USER_INACTIVE' | 'INVALID_STATUS' | 'CONFLICT';
    };

export async function approvePasswordRecovery(
  prisma: PrismaClient,
  input: {
    requestId: string;
    adminUserId: string;
    adminEmail: string | null;
    secret: string;
    now?: Date;
  },
): Promise<ApproveRecoveryResult> {
  const now = input.now ?? new Date();
  const recoveryCode = generateRecoveryCode();
  const expiresAt = new Date(now.getTime() + RECOVERY_CODE_TTL_MS);

  const txResult = await prisma.$transaction(async (tx) => {
    let record = await tx.passwordResetToken.findUnique({
      where: { id: input.requestId },
      select: {
        id: true,
        userId: true,
        status: true,
        purpose: true,
        usedAt: true,
        expiresAt: true,
        user: {
          select: {
            id: true,
            email: true,
            isActive: true,
          },
        },
      },
    });

    if (!record) {
      return { error: 'NOT_FOUND' as const };
    }

    const observedStatus = record.status;

    // Serialize all approvals and successful redemptions for this account
    // before taking any recovery-row locks. This gives multi-row updates one
    // consistent lock order and prevents cross-request deadlocks.
    await tx.$queryRawUnsafe(
      'WITH lock_acquired AS MATERIALIZED (SELECT pg_advisory_xact_lock(hashtextextended($1, 0))) SELECT 1::integer AS locked FROM lock_acquired',
      'flowmenu:password-recovery:' + record.userId,
    );

    // The row may have been approved/invalidated while this transaction
    // waited for the account lock, so all decisions must use a fresh read.
    record = await tx.passwordResetToken.findUnique({
      where: { id: input.requestId },
      select: {
        id: true,
        userId: true,
        status: true,
        purpose: true,
        usedAt: true,
        expiresAt: true,
        user: {
          select: {
            id: true,
            email: true,
            isActive: true,
          },
        },
      },
    });

    if (!record) {
      return { error: 'NOT_FOUND' as const };
    }
    if (record.status !== observedStatus) {
      return { error: 'CONFLICT' as const };
    }
    if (!record.user.isActive) {
      return { error: 'USER_INACTIVE' as const };
    }
    if (
      record.purpose !== RECOVERY_PURPOSE ||
      record.usedAt !== null ||
      (record.status !== 'PENDING' && record.status !== 'APPROVED')
    ) {
      return { error: 'INVALID_STATUS' as const };
    }

    // PENDING requests have a 24-hour lifetime. An expired request must not
    // be approvable even if it still appears as PENDING in the admin queue.
    if (record.status === 'PENDING' && record.expiresAt <= now) {
      const expired = await tx.passwordResetToken.updateMany({
        where: {
          id: record.id,
          status: 'PENDING',
          usedAt: null,
          expiresAt: { lte: now },
        },
        data: {
          status: 'EXPIRED',
          tokenHash: null,
        },
      });

      if (expired.count === 0) {
        return { error: 'CONFLICT' as const };
      }

      await recordAuditLogStrict(tx, {
        actorUserId: input.adminUserId,
        actorEmail: input.adminEmail,
        action: 'PASSWORD_RECOVERY_REQUEST_EXPIRED',
        entityType: 'PASSWORD_RECOVERY',
        entityId: record.id,
        metadata: {
          targetUserId: record.userId,
          purpose: RECOVERY_PURPOSE,
          expiredAt: now.toISOString(),
        },
      });

      return { error: 'INVALID_STATUS' as const };
    }

    const tokenHash = hashRecoveryCode({
      code: recoveryCode,
      userId: record.userId,
      purpose: RECOVERY_PURPOSE,
      secret: input.secret,
    });

    // Claim the selected request first. If another admin already changed it,
    // return without invalidating any other pending/approved request.
    const updated = await tx.passwordResetToken.updateMany({
      where: {
        id: record.id,
        status: record.status,
        usedAt: null,
        ...(record.status === 'PENDING' ? { expiresAt: { gt: now } } : {}),
      },
      data: {
        status: 'APPROVED',
        tokenHash,
        attemptsCount: 0,
        maxAttempts: RECOVERY_MAX_ATTEMPTS,
        reviewedByUserId: input.adminUserId,
        reviewedAt: now,
        rejectionReason: null,
        issuedAt: now,
        expiresAt,
      },
    });

    if (updated.count === 0) {
      return { error: 'CONFLICT' as const };
    }

    // Only the admin who successfully claimed this request may invalidate
    // other open recovery requests for the same account.
    await tx.passwordResetToken.updateMany({
      where: {
        userId: record.userId,
        id: { not: record.id },
        status: { in: ['PENDING', 'APPROVED'] },
        usedAt: null,
      },
      data: {
        status: 'INVALIDATED',
        tokenHash: null,
      },
    });

    await recordAuditLogStrict(tx, {
      actorUserId: input.adminUserId,
      actorEmail: input.adminEmail,
      action: 'PASSWORD_RECOVERY_APPROVED',
      entityType: 'PASSWORD_RECOVERY',
      entityId: record.id,
      metadata: {
        targetUserId: record.userId,
        purpose: RECOVERY_PURPOSE,
        identityConfirmed: true,
        expiresAt: expiresAt.toISOString(),
      },
    });

    return {
      ok: true as const,
      requestId: record.id,
      userId: record.userId,
      email: record.user.email,
    };
  }, { maxWait: 15_000, timeout: 30_000 });

  if ('error' in txResult && txResult.error !== undefined) {
    return { error: txResult.error };
  }

  return {
    ok: true,
    requestId: txResult.requestId,
    userId: txResult.userId,
    email: txResult.email,
    recoveryCode,
    expiresAt,
    issuedAt: now,
    status: 'APPROVED',
  };
}

export type RejectRecoveryResult =
  | {
      ok: true;
      requestId: string;
      status: 'REJECTED';
    }
  | {
      error: 'NOT_FOUND' | 'INVALID_STATUS' | 'CONFLICT';
    };

export async function rejectPasswordRecovery(
  prisma: PrismaClient,
  input: {
    requestId: string;
    adminUserId: string;
    adminEmail: string | null;
    reason?: string;
    now?: Date;
  },
): Promise<RejectRecoveryResult> {
  const now = input.now ?? new Date();
  const cleanReason = input.reason?.trim() ? input.reason.trim().slice(0, 240) : null;

  const txResult = await prisma.$transaction(async (tx) => {
    const record = await tx.passwordResetToken.findUnique({
      where: { id: input.requestId },
      select: {
        id: true,
        userId: true,
        status: true,
        usedAt: true,
      },
    });

    if (!record) {
      return { error: 'NOT_FOUND' as const };
    }
    if (record.usedAt !== null || (record.status !== 'PENDING' && record.status !== 'APPROVED')) {
      return { error: 'INVALID_STATUS' as const };
    }

    const updated = await tx.passwordResetToken.updateMany({
      where: {
        id: record.id,
        status: record.status,
        usedAt: null,
      },
      data: {
        status: 'REJECTED',
        tokenHash: null,
        reviewedByUserId: input.adminUserId,
        reviewedAt: now,
        rejectionReason: cleanReason,
      },
    });

    if (updated.count === 0) {
      return { error: 'CONFLICT' as const };
    }

    await recordAuditLogStrict(tx, {
      actorUserId: input.adminUserId,
      actorEmail: input.adminEmail,
      action: 'PASSWORD_RECOVERY_REJECTED',
      entityType: 'PASSWORD_RECOVERY',
      entityId: record.id,
      metadata: {
        targetUserId: record.userId,
        hasReason: Boolean(cleanReason),
      },
    });

    return {
      ok: true as const,
      requestId: record.id,
      userId: record.userId,
    };
  });

  if ('error' in txResult && txResult.error !== undefined) {
    return { error: txResult.error };
  }

  return {
    ok: true,
    requestId: txResult.requestId,
    status: 'REJECTED',
  };
}

export type CompleteRecoveryResult =
  | {
      ok: true;
      userId: string;
      email: string;
    }
  | {
      error:
        | 'INVALID_OR_EXPIRED_CODE'
        | 'EXPIRED_CODE'
        | 'MAX_ATTEMPTS_EXCEEDED'
        | 'INVALID_CODE';
    };

export async function completePasswordRecovery(
  prisma: PrismaClient,
  input: {
    email: string;
    code: string;
    password: string;
    secret: string;
    now?: Date;
  },
): Promise<CompleteRecoveryResult> {
  const now = input.now ?? new Date();
  const normalizedEmail = input.email.trim().toLowerCase();

  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: {
      id: true,
      email: true,
      authProvider: true,
      isActive: true,
    },
  });

  if (!user || !user.isActive) {
    return { error: 'INVALID_OR_EXPIRED_CODE' };
  }

  const tokenRecord = await prisma.passwordResetToken.findFirst({
    where: {
      userId: user.id,
      purpose: RECOVERY_PURPOSE,
      status: 'APPROVED',
      usedAt: null,
    },
    orderBy: { issuedAt: 'desc' },
    select: {
      id: true,
      userId: true,
      tokenHash: true,
      purpose: true,
      status: true,
      attemptsCount: true,
      maxAttempts: true,
      usedAt: true,
      expiresAt: true,
    },
  });

  if (!tokenRecord || !tokenRecord.tokenHash) {
    return { error: 'INVALID_OR_EXPIRED_CODE' };
  }

  if (tokenRecord.expiresAt <= now) {
    await prisma.$transaction(async (tx) => {
      const expired = await tx.passwordResetToken.updateMany({
        where: {
          id: tokenRecord.id,
          status: 'APPROVED',
          usedAt: null,
          expiresAt: { lte: now },
        },
        data: {
          status: 'EXPIRED',
          tokenHash: null,
        },
      });
      if (expired.count > 0) {
        await recordAuditLogStrict(tx, {
          actorUserId: user.id,
          actorEmail: user.email,
          action: 'PASSWORD_RECOVERY_CODE_EXPIRED',
          entityType: 'PASSWORD_RECOVERY',
          entityId: tokenRecord.id,
          metadata: {
            purpose: RECOVERY_PURPOSE,
            expiredAt: now.toISOString(),
          },
        });
      }
    });
    return { error: 'EXPIRED_CODE' };
  }

  if (tokenRecord.attemptsCount >= tokenRecord.maxAttempts) {
    await prisma.$transaction(async (tx) => {
      const invalidated = await tx.passwordResetToken.updateMany({
        where: {
          id: tokenRecord.id,
          status: 'APPROVED',
          usedAt: null,
          attemptsCount: { gte: tokenRecord.maxAttempts },
        },
        data: {
          status: 'INVALIDATED',
          tokenHash: null,
        },
      });
      if (invalidated.count > 0) {
        await recordAuditLogStrict(tx, {
          actorUserId: user.id,
          actorEmail: user.email,
          action: 'PASSWORD_RECOVERY_MAX_ATTEMPTS',
          entityType: 'PASSWORD_RECOVERY',
          entityId: tokenRecord.id,
          metadata: {
            purpose: RECOVERY_PURPOSE,
            attemptsCount: tokenRecord.attemptsCount,
            maxAttempts: tokenRecord.maxAttempts,
          },
        });
      }
    });
    return { error: 'MAX_ATTEMPTS_EXCEEDED' };
  }

  const codeMatches = verifyRecoveryCodeHash({
    code: input.code,
    userId: user.id,
    purpose: RECOVERY_PURPOSE,
    secret: input.secret,
    storedHash: tokenRecord.tokenHash,
  });

  if (!codeMatches) {
    await prisma.$transaction(async (tx) => {
      // A single conditional UPDATE performs the increment atomically. Under
      // PostgreSQL row locking, concurrent requests re-check the predicate
      // after waiting, so attempts cannot be lost or exceed the configured cap.
      const incremented = await tx.passwordResetToken.updateMany({
        where: {
          id: tokenRecord.id,
          userId: user.id,
          purpose: RECOVERY_PURPOSE,
          status: 'APPROVED',
          usedAt: null,
          expiresAt: { gt: now },
          tokenHash: tokenRecord.tokenHash,
          attemptsCount: { lt: tokenRecord.maxAttempts },
        },
        data: {
          attemptsCount: { increment: 1 },
        },
      });

      if (incremented.count === 0) {
        return;
      }

      const latest = await tx.passwordResetToken.findUnique({
        where: { id: tokenRecord.id },
        select: {
          attemptsCount: true,
          maxAttempts: true,
          status: true,
          usedAt: true,
        },
      });

      if (!latest || latest.status !== 'APPROVED' || latest.usedAt !== null) {
        return;
      }

      const exhausted = latest.attemptsCount >= latest.maxAttempts;
      if (exhausted) {
        await tx.passwordResetToken.updateMany({
          where: {
            id: tokenRecord.id,
            status: 'APPROVED',
            usedAt: null,
            attemptsCount: { gte: latest.maxAttempts },
          },
          data: {
            status: 'INVALIDATED',
            tokenHash: null,
          },
        });
      }

      await recordAuditLogStrict(tx, {
        actorUserId: user.id,
        actorEmail: user.email,
        action: 'PASSWORD_RECOVERY_INVALID_CODE',
        entityType: 'PASSWORD_RECOVERY',
        entityId: tokenRecord.id,
        metadata: {
          attemptsCount: latest.attemptsCount,
          maxAttempts: latest.maxAttempts,
          invalidated: exhausted,
        },
      });
    }, { maxWait: 15_000, timeout: 30_000 });
    return { error: 'INVALID_CODE' };
  }

  const passwordHash = await hashPassword(input.password);

  const txOutcome = await prisma.$transaction(async (tx) => {
    // Share the per-account lock with admin approvals before claiming this
    // request and invalidating peers; this prevents cross-row lock cycles.
    await tx.$queryRawUnsafe(
      'WITH lock_acquired AS MATERIALIZED (SELECT pg_advisory_xact_lock(hashtextextended($1, 0))) SELECT 1::integer AS locked FROM lock_acquired',
      'flowmenu:password-recovery:' + user.id,
    );

    const claimed = await tx.passwordResetToken.updateMany({
      where: {
        id: tokenRecord.id,
        userId: user.id,
        purpose: RECOVERY_PURPOSE,
        status: 'APPROVED',
        usedAt: null,
        expiresAt: { gt: now },
        attemptsCount: { lt: tokenRecord.maxAttempts },
        tokenHash: tokenRecord.tokenHash,
      },
      data: {
        status: 'USED',
        usedAt: now,
        tokenHash: null,
      },
    });

    if (claimed.count === 0) {
      return { error: 'INVALID_OR_EXPIRED_CODE' as const };
    }

    await tx.passwordResetToken.updateMany({
      where: {
        userId: user.id,
        id: { not: tokenRecord.id },
        status: { in: ['PENDING', 'APPROVED'] },
        usedAt: null,
      },
      data: {
        status: 'INVALIDATED',
        tokenHash: null,
      },
    });

    await tx.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        sessionsRevokedAt: now,
        authProvider: user.authProvider === 'GOOGLE' ? 'HYBRID' : user.authProvider,
      },
    });

    await tx.userSession.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: now },
    });

    await recordAuditLogStrict(tx, {
      actorUserId: user.id,
      actorEmail: user.email,
      action: 'PASSWORD_RESET_COMPLETED',
      entityType: 'USER',
      entityId: user.id,
      metadata: {
        requestId: tokenRecord.id,
        purpose: RECOVERY_PURPOSE,
      },
    });

    return { ok: true as const };
  }, { maxWait: 15_000, timeout: 30_000 });

  if ('error' in txOutcome && txOutcome.error !== undefined) {
    return { error: txOutcome.error };
  }

  return {
    ok: true,
    userId: user.id,
    email: user.email,
  };
}
