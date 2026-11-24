import { randomUUID } from 'node:crypto';
import type { PrismaClient, RestaurantRole } from '@prisma/client';
import { emitUserNotification } from '../events/orderAlerts.ts';
import type {
  NotificationAudience,
  NotificationCategory,
  UnifiedNotificationRecord,
} from '../../shared/notifications.ts';
import type { OrderStatusValue } from '../../shared/order.ts';

declare global {
  var _flowmenuNotifSchemaPromise: Promise<void> | undefined;
}

async function ensureNotificationSchemaOnce(prisma: PrismaClient): Promise<void> {
  if (!globalThis._flowmenuNotifSchemaPromise) {
    globalThis._flowmenuNotifSchemaPromise = (async () => {
      try {
        await prisma.$executeRawUnsafe(`
          DO $$ BEGIN
            CREATE TYPE "public"."NotificationCategory" AS ENUM (
              'TABLE_CALL',
              'TABLE_CALL_RESOLVED',
              'NEW_ORDER',
              'ORDER_STATUS',
              'NEW_REVIEW',
              'LOYALTY_REWARD',
              'SUBSCRIPTION_ALERT',
              'RENEWAL_SUBMITTED',
              'TEAM_ACCESS'
            );
          EXCEPTION WHEN duplicate_object THEN NULL;
          END $$;
        `);
        await prisma.$executeRawUnsafe(`
          DO $$ BEGIN
            CREATE TYPE "public"."NotificationAudience" AS ENUM (
              'CUSTOMER',
              'RESTAURANT',
              'SUPER_ADMIN'
            );
          EXCEPTION WHEN duplicate_object THEN NULL;
          END $$;
        `);
        await prisma.$executeRawUnsafe(`
          ALTER TABLE "public"."table_calls"
          ADD COLUMN IF NOT EXISTS "customer_user_id" UUID;
        `);
        await prisma.$executeRawUnsafe(`
          CREATE TABLE IF NOT EXISTS "public"."system_notifications" (
            "id" UUID NOT NULL,
            "user_id" UUID NOT NULL,
            "restaurant_id" UUID,
            "category" "public"."NotificationCategory" NOT NULL,
            "audience" "public"."NotificationAudience" NOT NULL DEFAULT 'CUSTOMER',
            "title" TEXT NOT NULL,
            "message" TEXT NOT NULL,
            "action_path" TEXT,
            "reference_id" TEXT,
            "is_read" BOOLEAN NOT NULL DEFAULT false,
            "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT "system_notifications_pkey" PRIMARY KEY ("id")
          );
        `);
        await prisma.$executeRawUnsafe(`
          CREATE INDEX IF NOT EXISTS "system_notifications_user_id_is_read_created_at_idx"
          ON "public"."system_notifications"("user_id", "is_read", "created_at");
        `);
      } catch {
        // Ignore if database permissions prohibit DDL; regular queries handle fallback
      }
    })().catch(() => {
      globalThis._flowmenuNotifSchemaPromise = undefined;
    });
  }

  return globalThis._flowmenuNotifSchemaPromise;
}

export interface CreateSystemNotificationInput {
  prisma: PrismaClient;
  userIds: readonly string[];
  restaurantId?: string | null;
  restaurantName?: string | null;
  restaurantSlug?: string | null;
  category: NotificationCategory;
  audience: NotificationAudience;
  title: string;
  message: string;
  actionPath?: string | null;
  referenceId?: string | null;
}

export async function dispatchSystemNotifications(
  input: CreateSystemNotificationInput,
): Promise<void> {
  const uniqueUserIds = Array.from(new Set(input.userIds.map((id) => id.trim()).filter(Boolean)));
  if (uniqueUserIds.length === 0) return;

  const insertBatch = async () => {
    const createdAt = new Date();
    const rows = uniqueUserIds.map((userId) => ({
      id: randomUUID(),
      userId,
      restaurantId: input.restaurantId ?? null,
      category: input.category,
      audience: input.audience,
      title: input.title,
      message: input.message,
      actionPath: input.actionPath ?? null,
      referenceId: input.referenceId ?? null,
      isRead: false,
      createdAt,
    }));

    await input.prisma.systemNotification.createMany({
      data: rows,
    });

    for (const row of rows) {
      emitUserNotification({
        id: row.id,
        userId: row.userId,
        category: row.category,
        audience: row.audience,
        restaurantId: row.restaurantId,
        restaurantName: input.restaurantName ?? null,
        restaurantSlug: input.restaurantSlug ?? null,
        title: row.title,
        message: row.message,
        actionPath: row.actionPath,
        referenceId: row.referenceId,
        isRead: false,
        createdAt: row.createdAt.toISOString(),
      });
    }
  };

  try {
    await insertBatch();
  } catch {
    try {
      await ensureNotificationSchemaOnce(input.prisma);
      await insertBatch();
    } catch (err: unknown) {
      console.warn(
        '[FlowMenu Notifications] Falha ao enviar notificação do sistema:',
        err instanceof Error ? err.message : 'ERROR',
      );
    }
  }
}

export async function notifyRestaurantMembers(input: {
  prisma: PrismaClient;
  restaurantId: string;
  restaurantName: string;
  restaurantSlug: string;
  roles?: RestaurantRole[];
  requireOrderPermission?: boolean;
  category: NotificationCategory;
  title: string;
  message: string;
  actionPath?: string | null;
  referenceId?: string | null;
}): Promise<void> {
  try {
    const allowedRoles = input.roles ?? ['RESTAURANT_ADMIN', 'STAFF'];
    const memberships = await input.prisma.membership.findMany({
      where: {
        restaurantId: input.restaurantId,
        role: { in: allowedRoles },
        user: { isActive: true },
      },
      select: {
        userId: true,
        role: true,
        canManageOrders: true,
      },
    });

    const recipientIds = memberships
      .filter((m) => {
        if (!input.requireOrderPermission) return true;
        return m.role === 'RESTAURANT_ADMIN' || m.canManageOrders;
      })
      .map((m) => m.userId);

    await dispatchSystemNotifications({
      prisma: input.prisma,
      userIds: recipientIds,
      restaurantId: input.restaurantId,
      restaurantName: input.restaurantName,
      restaurantSlug: input.restaurantSlug,
      category: input.category,
      audience: 'RESTAURANT',
      title: input.title,
      message: input.message,
      actionPath: input.actionPath ?? '/painel?secao=orders',
      referenceId: input.referenceId ?? null,
    });
  } catch (err: unknown) {
    console.warn(
      '[FlowMenu Notifications] Falha ao localizar equipa do restaurante:',
      err instanceof Error ? err.message : 'ERROR',
    );
  }
}

export async function notifySuperAdmins(input: {
  prisma: PrismaClient;
  restaurantId?: string | null;
  restaurantName?: string | null;
  restaurantSlug?: string | null;
  category: NotificationCategory;
  title: string;
  message: string;
  actionPath?: string | null;
  referenceId?: string | null;
}): Promise<void> {
  try {
    const admins = await input.prisma.user.findMany({
      where: {
        globalRole: 'SUPER_ADMIN',
        isActive: true,
      },
      select: { id: true },
    });

    await dispatchSystemNotifications({
      prisma: input.prisma,
      userIds: admins.map((a) => a.id),
      restaurantId: input.restaurantId ?? null,
      restaurantName: input.restaurantName ?? null,
      restaurantSlug: input.restaurantSlug ?? null,
      category: input.category,
      audience: 'SUPER_ADMIN',
      title: input.title,
      message: input.message,
      actionPath: input.actionPath ?? '/painel?secao=admin_subscriptions',
      referenceId: input.referenceId ?? null,
    });
  } catch (err: unknown) {
    console.warn(
      '[FlowMenu Notifications] Falha ao notificar Super Admins:',
      err instanceof Error ? err.message : 'ERROR',
    );
  }
}

export async function listUnifiedNotificationsForUser(
  prisma: PrismaClient,
  userId: string,
): Promise<{ notifications: UnifiedNotificationRecord[]; unreadCount: number }> {
  const fetchSystemRows = async () => {
    try {
      const [rows, unread] = await Promise.all([
        prisma.systemNotification.findMany({
          where: { userId },
          orderBy: { createdAt: 'desc' },
          take: 40,
          select: {
            id: true,
            category: true,
            audience: true,
            restaurantId: true,
            title: true,
            message: true,
            actionPath: true,
            referenceId: true,
            isRead: true,
            createdAt: true,
            restaurant: {
              select: { name: true, slug: true },
            },
          },
        }),
        prisma.systemNotification.count({
          where: { userId, isRead: false },
        }),
      ]);
      return { rows, unread };
    } catch {
      await ensureNotificationSchemaOnce(prisma);
      return { rows: [], unread: 0 };
    }
  };

  const [systemResult, orderRows, orderUnread] = await Promise.all([
    fetchSystemRows(),
    prisma.orderNotification.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 40,
      select: {
        id: true,
        orderId: true,
        restaurantId: true,
        status: true,
        title: true,
        message: true,
        isRead: true,
        createdAt: true,
        order: { select: { orderNumber: true } },
        restaurant: { select: { name: true, slug: true } },
      },
    }),
    prisma.orderNotification.count({
      where: { userId, isRead: false },
    }),
  ]);

  const mappedSystem: UnifiedNotificationRecord[] = systemResult.rows.map((row) => ({
    id: row.id,
    category: row.category as NotificationCategory,
    audience: row.audience as NotificationAudience,
    restaurantId: row.restaurantId,
    restaurantName: row.restaurant?.name ?? null,
    restaurantSlug: row.restaurant?.slug ?? null,
    title: row.title,
    message: row.message,
    actionPath: row.actionPath,
    referenceId: row.referenceId,
    isRead: row.isRead,
    createdAt: row.createdAt.toISOString(),
  }));

  const mappedOrders: UnifiedNotificationRecord[] = orderRows.map((n) => ({
    id: n.id,
    category: 'ORDER_STATUS',
    audience: 'CUSTOMER',
    restaurantId: n.restaurantId,
    restaurantName: n.restaurant.name,
    restaurantSlug: n.restaurant.slug,
    orderId: n.orderId,
    orderNumber: n.order.orderNumber,
    status: n.status as OrderStatusValue,
    title: n.title,
    message: n.message,
    actionPath: '/meus-pedidos',
    referenceId: n.orderId,
    isRead: n.isRead,
    createdAt: n.createdAt.toISOString(),
  }));

  const merged = [...mappedSystem, ...mappedOrders]
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, 45);

  return {
    notifications: merged,
    unreadCount: systemResult.unread + orderUnread,
  };
}

export async function markUnifiedNotificationsRead(
  prisma: PrismaClient,
  userId: string,
  notificationId?: string,
): Promise<{ unreadCount: number }> {
  const updateSystem = async () => {
    try {
      await prisma.systemNotification.updateMany({
        where: notificationId
          ? { id: notificationId, userId }
          : { userId, isRead: false },
        data: { isRead: true },
      });
    } catch {
      // Ignore if table not yet initialized
    }
  };

  await Promise.all([
    updateSystem(),
    prisma.orderNotification.updateMany({
      where: notificationId
        ? { id: notificationId, userId }
        : { userId, isRead: false },
      data: { isRead: true },
    }),
  ]);

  const [sysUnread, orderUnread] = await Promise.all([
    prisma.systemNotification
      .count({ where: { userId, isRead: false } })
      .catch(() => 0),
    prisma.orderNotification.count({ where: { userId, isRead: false } }),
  ]);

  return { unreadCount: sysUnread + orderUnread };
}
