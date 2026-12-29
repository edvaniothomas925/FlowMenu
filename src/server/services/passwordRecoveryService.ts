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
import { recordAuditLog } from './auditLog.ts';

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

  const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);
  const recentRequests = await prisma.passwordResetToken.findMany({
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
    return {
      requested: true,
      message: NEUTRAL_RECOVERY_REQUEST_MESSAGE,
      created: false,
      throttled: true,
    };
  }

  const requestExpiresAt = new Date(now.getTime() + RECOVERY_REQUEST_TTL_MS);
  const created = await prisma.passwordResetToken.create({
    data: {
      userId: user.id,
      tokenHash: null,
      purpose: RECOVERY_PURPOSE,
      status: 'PENDING',
      attemptsCount: 0,
      maxAttempts: RECOVERY_MAX_ATTEMPTS,
      requestIpHash: hashRecoveryIp(input.clientIp),
      expiresAt: requestExpiresAt,
    },
    select: { id: true },
  });

  await recordAuditLog(prisma, {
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

  return {
    requested: true,
    message: NEUTRAL_RECOVERY_REQUEST_MESSAGE,
    created: true,
    throttled: false,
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
    const record = await tx.passwordResetToken.findUnique({
      where: { id: input.requestId },
      select: {
        id: true,
        userId: true,
        status: true,
        purpose: true,
        usedAt: true,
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

    const tokenHash = hashRecoveryCode({
      code: recoveryCode,
      userId: record.userId,
      purpose: RECOVERY_PURPOSE,
      secret: input.secret,
    });

    // Invalida quaisquer outros pedidos/códigos abertos da mesma conta antes de emitir o novo.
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

    const updated = await tx.passwordResetToken.updateMany({
      where: {
        id: record.id,
        status: record.status,
        usedAt: null,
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

    return {
      ok: true as const,
      requestId: record.id,
      userId: record.userId,
      email: record.user.email,
    };
  });

  if ('error' in txResult && txResult.error !== undefined) {
    return { error: txResult.error };
  }

  // O código em texto simples nunca é gravado em logs nem em auditoria.
  await recordAuditLog(prisma, {
    actorUserId: input.adminUserId,
    actorEmail: input.adminEmail,
    action: 'PASSWORD_RECOVERY_APPROVED',
    entityType: 'PASSWORD_RECOVERY',
    entityId: txResult.requestId,
    metadata: {
      targetUserId: txResult.userId,
      purpose: RECOVERY_PURPOSE,
      identityConfirmed: true,
      expiresAt: expiresAt.toISOString(),
    },
  });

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

    return {
      ok: true as const,
      requestId: record.id,
      userId: record.userId,
    };
  });

  if ('error' in txResult && txResult.error !== undefined) {
    return { error: txResult.error };
  }

  await recordAuditLog(prisma, {
    actorUserId: input.adminUserId,
    actorEmail: input.adminEmail,
    action: 'PASSWORD_RECOVERY_REJECTED',
    entityType: 'PASSWORD_RECOVERY',
    entityId: txResult.requestId,
    metadata: {
      targetUserId: txResult.userId,
      hasReason: Boolean(cleanReason),
    },
  });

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
    await prisma.passwordResetToken.updateMany({
      where: {
        id: tokenRecord.id,
        status: 'APPROVED',
        usedAt: null,
      },
      data: {
        status: 'EXPIRED',
        tokenHash: null,
      },
    });
    return { error: 'EXPIRED_CODE' };
  }

  if (tokenRecord.attemptsCount >= tokenRecord.maxAttempts) {
    await prisma.passwordResetToken.updateMany({
      where: {
        id: tokenRecord.id,
        status: 'APPROVED',
        usedAt: null,
      },
      data: {
        status: 'INVALIDATED',
        tokenHash: null,
      },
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
      const latest = await tx.passwordResetToken.findUnique({
        where: { id: tokenRecord.id },
        select: { attemptsCount: true, maxAttempts: true, status: true, usedAt: true },
      });
      if (!latest || latest.status !== 'APPROVED' || latest.usedAt !== null) {
        return;
      }
      const nextAttempts = latest.attemptsCount + 1;
      const exhausted = nextAttempts >= latest.maxAttempts;
      await tx.passwordResetToken.update({
        where: { id: tokenRecord.id },
        data: exhausted
          ? {
              attemptsCount: nextAttempts,
              status: 'INVALIDATED',
              tokenHash: null,
            }
          : {
              attemptsCount: nextAttempts,
            },
      });
    });
    return { error: 'INVALID_CODE' };
  }

  const passwordHash = await hashPassword(input.password);

  const txOutcome = await prisma.$transaction(async (tx) => {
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

    return { ok: true as const };
  });

  if ('error' in txOutcome && txOutcome.error !== undefined) {
    return { error: txOutcome.error };
  }

  await recordAuditLog(prisma, {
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

  return {
    ok: true,
    userId: user.id,
    email: user.email,
  };
}
