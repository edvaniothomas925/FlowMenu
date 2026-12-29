import type { PrismaClient } from '../../generated/prisma/client.ts';
import { logServerWarn, redactSensitiveData } from '../security/logger.ts';

export interface AuditLogInput {
  actorUserId?: string | null;
  actorEmail?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  restaurantId?: string | null;
  metadata?: Record<string, unknown> | null;
}

type AuditLogWriter = Pick<PrismaClient, 'auditLog'>;

/**
 * Writes an audit event and propagates failures so callers can include it in
 * the same database transaction as the sensitive state change.
 */
export async function recordAuditLogStrict(
  prisma: AuditLogWriter,
  input: AuditLogInput,
): Promise<void> {
  const safeMetadata = input.metadata
    ? (redactSensitiveData(input.metadata) as object)
    : undefined;
  await prisma.auditLog.create({
    data: {
      actorUserId: input.actorUserId ?? null,
      actorEmail: input.actorEmail ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      restaurantId: input.restaurantId ?? null,
      metadata: safeMetadata,
    },
  });
}

/**
 * Best-effort audit writer kept for non-critical legacy call sites.
 * Password-recovery operations use recordAuditLogStrict inside their transaction.
 */
export async function recordAuditLog(
  prisma: PrismaClient,
  input: AuditLogInput,
): Promise<void> {
  try {
    await recordAuditLogStrict(prisma, input);
  } catch (err: unknown) {
    logServerWarn('audit_log_write', err);
  }
}
