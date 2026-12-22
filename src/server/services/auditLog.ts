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

export async function recordAuditLog(
  prisma: PrismaClient,
  input: AuditLogInput,
): Promise<void> {
  try {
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
  } catch (err: unknown) {
    logServerWarn('audit_log_write', err);
  }
}
