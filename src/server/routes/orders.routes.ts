import { Router } from 'express';
import type { Response } from 'express';
import { getPrismaClient } from '../db/prisma.ts';
import { emitOrderAlert } from '../events/orderAlerts.ts';
import { getAuthorizedRestaurantMembership, requireAuth } from '../middleware/auth.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import { checkRestaurantBillingAccess } from '../services/subscriptionEnforcement.ts';
import { computeRestaurantAnalytics, evaluateLoyaltyProgress } from '../../shared/growth.ts';
import { buildOrderStatusNotificationCopy } from '../../shared/order.ts';
import type { OrderStatusValue } from '../../shared/order.ts';
import { updateOrderStatusSchema, uuidParamSchema } from '../../shared/validation.ts';

function serializeOrder(order: {
  id: string;
  restaurantId: string;
  customerUserId: string | null;
  orderNumber: string;
  customerName: string;
  customerPhone: string | null;
  deliveryAddress: string | null;
  tableLabel: string | null;
  fulfillmentType: string;
  deliveryFeeKz: { toString(): string } | number;
  notes: string | null;
  totalKz: { toString(): string } | number;
  status: string;
  sentViaWhatsapp: boolean;
  loyaltyAwarded: boolean;
  createdAt: Date;
  updatedAt: Date;
  items: Array<{
    id: string;
    productId: string | null;
    productName: string;
    selectedOptionsSummary: string | null;
    unitPriceKz: { toString(): string } | number;
    quantity: number;
    subtotalKz: { toString(): string } | number;
  }>;
}) {
  const { customerUserId, ...rest } = order;
  return {
    ...rest,
    hasCustomerAccount: Boolean(customerUserId),
    deliveryFeeKz: Number(order.deliveryFeeKz),
    totalKz: Number(order.totalKz),
    items: order.items.map((item) => ({
      ...item,
      unitPriceKz: Number(item.unitPriceKz),
      subtotalKz: Number(item.subtotalKz),
    })),
  };
}

export function createOrdersRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/', async (req: AuthenticatedRequest, res: Response) => {
    const restaurantIdCheck = uuidParamSchema.safeParse(req.query.restaurantId);
    if (!restaurantIdCheck.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'Parâmetro restaurantId inválido ou em falta.',
      });
      return;
    }

    const restaurantId = restaurantIdCheck.data;
    const access = getAuthorizedRestaurantMembership(req.auth!, restaurantId, [
      'RESTAURANT_ADMIN',
      'STAFF',
    ]);
    if (!access.allowed) {
      res.status(403).json({
        error: 'TENANT_ACCESS_DENIED',
        message: 'Sem permissão para consultar pedidos deste estabelecimento.',
      });
      return;
    }

    if (access.membership?.role === 'STAFF' && !access.membership.canManageOrders) {
      res.status(403).json({
        error: 'STAFF_PERMISSION_DENIED',
        message: 'A sua conta de funcionário não tem permissão para gerir pedidos.',
      });
      return;
    }

    const statusRaw = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const validStatuses = new Set([
      'PENDING',
      'CONFIRMED',
      'PREPARING',
      'READY',
      'COMPLETED',
      'CANCELLED',
    ]);

    const whereClause: Record<string, unknown> = { restaurantId };
    if (statusRaw && validStatuses.has(statusRaw)) {
      whereClause.status = statusRaw;
    }

    try {
      const prisma = getPrismaClient();
      const orders = await prisma.order.findMany({
        where: whereClause,
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: {
          id: true,
          restaurantId: true,
          customerUserId: true,
          orderNumber: true,
          customerName: true,
          customerPhone: true,
          deliveryAddress: true,
          tableLabel: true,
          fulfillmentType: true,
          deliveryFeeKz: true,
          notes: true,
          totalKz: true,
          status: true,
          sentViaWhatsapp: true,
          loyaltyAwarded: true,
          createdAt: true,
          updatedAt: true,
          items: {
            select: {
              id: true,
              productId: true,
              productName: true,
              selectedOptionsSummary: true,
              unitPriceKz: true,
              quantity: true,
              subtotalKz: true,
            },
          },
        },
      });

      res.status(200).json({
        orders: orders.map(serializeOrder),
      });
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao carregar pedidos.',
      });
    }
  });

  router.get('/analytics', async (req: AuthenticatedRequest, res: Response) => {
    const restaurantIdCheck = uuidParamSchema.safeParse(req.query.restaurantId);
    if (!restaurantIdCheck.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'Parâmetro restaurantId inválido ou em falta.',
      });
      return;
    }

    const restaurantId = restaurantIdCheck.data;
    const access = getAuthorizedRestaurantMembership(req.auth!, restaurantId, [
      'RESTAURANT_ADMIN',
      'STAFF',
    ]);
    if (!access.allowed) {
      res.status(403).json({
        error: 'TENANT_ACCESS_DENIED',
        message: 'Sem permissão para consultar análises deste estabelecimento.',
      });
      return;
    }
    if (access.membership?.role === 'STAFF' && !access.membership.canManageOrders) {
      res.status(403).json({
        error: 'STAFF_PERMISSION_DENIED',
        message: 'A sua conta de funcionário não tem permissão para gerir pedidos.',
      });
      return;
    }

    const rawDays = Number(req.query.days ?? 30);
    const days = Number.isFinite(rawDays) && rawDays >= 1 && rawDays <= 365 ? Math.round(rawDays) : 30;
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    try {
      const prisma = getPrismaClient();
      const [recentOrders, loyaltyCards, settings] = await Promise.all([
        prisma.order.findMany({
          where: {
            restaurantId,
            createdAt: { gte: since },
          },
          orderBy: { createdAt: 'desc' },
          take: 1000,
          select: {
            id: true,
            status: true,
            fulfillmentType: true,
            totalKz: true,
            createdAt: true,
            items: {
              select: {
                productName: true,
                quantity: true,
                subtotalKz: true,
              },
            },
          },
        }),
        prisma.loyaltyCard.findMany({
          where: { restaurantId },
          orderBy: [{ stampsCount: 'desc' }, { updatedAt: 'desc' }],
          take: 50,
          select: {
            id: true,
            stampsCount: true,
            redeemedCount: true,
            lastStampAt: true,
            user: {
              select: {
                id: true,
                name: true,
                email: true,
                phone: true,
              },
            },
          },
        }),
        prisma.restaurantSettings.findUnique({
          where: { restaurantId },
          select: {
            loyaltyEnabled: true,
            loyaltyTargetOrders: true,
            loyaltyRewardText: true,
          },
        }),
      ]);

      const analytics = computeRestaurantAnalytics(
        recentOrders.map((o) => ({
          id: o.id,
          status: o.status,
          fulfillmentType: o.fulfillmentType,
          totalKz: Number(o.totalKz),
          createdAt: o.createdAt,
          items: o.items.map((it) => ({
            productName: it.productName,
            quantity: it.quantity,
            subtotalKz: Number(it.subtotalKz),
          })),
        })),
        days,
      );

      const loyaltyEnabled = Boolean(settings?.loyaltyEnabled);
      const targetOrders = settings?.loyaltyTargetOrders ?? 8;
      const rewardText = settings?.loyaltyRewardText ?? null;

      res.status(200).json({
        analytics,
        loyaltyConfig: {
          enabled: loyaltyEnabled,
          targetOrders,
          rewardText,
        },
        loyaltyCards: loyaltyCards.map((card) => ({
          id: card.id,
          stampsCount: card.stampsCount,
          redeemedCount: card.redeemedCount,
          lastStampAt: card.lastStampAt ? card.lastStampAt.toISOString() : null,
          user: card.user,
          progress: evaluateLoyaltyProgress({
            enabled: loyaltyEnabled,
            stampsCount: card.stampsCount,
            targetOrders,
            rewardText,
          }),
        })),
      });
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao calcular resumo financeiro e fidelidade.',
      });
    }
  });

  router.get('/table-calls', async (req: AuthenticatedRequest, res: Response) => {
    const restaurantIdCheck = uuidParamSchema.safeParse(req.query.restaurantId);
    if (!restaurantIdCheck.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'Parâmetro restaurantId inválido ou em falta.',
      });
      return;
    }

    const restaurantId = restaurantIdCheck.data;
    const access = getAuthorizedRestaurantMembership(req.auth!, restaurantId, [
      'RESTAURANT_ADMIN',
      'STAFF',
    ]);
    if (!access.allowed) {
      res.status(403).json({
        error: 'TENANT_ACCESS_DENIED',
        message: 'Sem permissão para consultar chamadas de mesa.',
      });
      return;
    }

    if (access.membership?.role === 'STAFF' && !access.membership.canManageOrders) {
      res.status(403).json({
        error: 'STAFF_PERMISSION_DENIED',
        message: 'A sua conta de funcionário não tem permissão para gerir mesas e pedidos.',
      });
      return;
    }

    try {
      const prisma = getPrismaClient();
      const tableCalls = await prisma.tableCall.findMany({
        where: { restaurantId },
        orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
        take: 40,
        select: {
          id: true,
          restaurantId: true,
          tableLabel: true,
          callType: true,
          status: true,
          notes: true,
          createdAt: true,
          resolvedAt: true,
        },
      });

      res.status(200).json({ tableCalls });
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao consultar chamadas de mesa.',
      });
    }
  });

  router.patch('/table-calls/:id', async (req: AuthenticatedRequest, res: Response) => {
    const idCheck = uuidParamSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'ID da chamada inválido.' });
      return;
    }

    try {
      const prisma = getPrismaClient();
      const existing = await prisma.tableCall.findUnique({
        where: { id: idCheck.data },
        select: { id: true, restaurantId: true },
      });

      if (!existing) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Chamada de mesa não encontrada.' });
        return;
      }

      const access = getAuthorizedRestaurantMembership(req.auth!, existing.restaurantId, [
        'RESTAURANT_ADMIN',
        'STAFF',
      ]);
      if (!access.allowed) {
        res.status(403).json({
          error: 'TENANT_ACCESS_DENIED',
          message: 'Sem permissão para atender esta chamada.',
        });
        return;
      }

      if (access.membership?.role === 'STAFF' && !access.membership.canManageOrders) {
        res.status(403).json({
          error: 'STAFF_PERMISSION_DENIED',
          message: 'A sua conta não tem permissão para gerir mesas.',
        });
        return;
      }

      const billing = await checkRestaurantBillingAccess(prisma, existing.restaurantId);
      if (!billing.allowed) {
        res.status(403).json({
          error: 'SUBSCRIPTION_SUSPENDED',
          message:
            billing.evaluation.message ??
            'Conta suspensa por falta de renovação da mensalidade.',
        });
        return;
      }

      const updated = await prisma.tableCall.update({
        where: { id: existing.id },
        data: {
          status: 'RESOLVED',
          resolvedAt: new Date(),
        },
        select: {
          id: true,
          restaurantId: true,
          tableLabel: true,
          callType: true,
          status: true,
          notes: true,
          createdAt: true,
          resolvedAt: true,
        },
      });

      res.status(200).json({ tableCall: updated });
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao marcar chamada como atendida.',
      });
    }
  });

  router.post('/loyalty/:cardId/redeem', async (req: AuthenticatedRequest, res: Response) => {
    const idCheck = uuidParamSchema.safeParse(req.params.cardId);
    if (!idCheck.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'ID do cartão inválido.' });
      return;
    }

    try {
      const prisma = getPrismaClient();
      const card = await prisma.loyaltyCard.findUnique({
        where: { id: idCheck.data },
        select: {
          id: true,
          restaurantId: true,
          stampsCount: true,
          redeemedCount: true,
          restaurant: {
            select: {
              settings: {
                select: {
                  loyaltyEnabled: true,
                  loyaltyTargetOrders: true,
                },
              },
            },
          },
        },
      });

      if (!card) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Cartão de fidelidade não encontrado.' });
        return;
      }

      const access = getAuthorizedRestaurantMembership(req.auth!, card.restaurantId, [
        'RESTAURANT_ADMIN',
        'STAFF',
      ]);
      if (!access.allowed) {
        res.status(403).json({
          error: 'TENANT_ACCESS_DENIED',
          message: 'Sem permissão para resgatar prémios deste restaurante.',
        });
        return;
      }
      if (access.membership?.role === 'STAFF' && !access.membership.canManageOrders) {
        res.status(403).json({
          error: 'STAFF_PERMISSION_DENIED',
          message: 'A sua conta de funcionário não tem permissão para gerir pedidos.',
        });
        return;
      }

      const billing = await checkRestaurantBillingAccess(prisma, card.restaurantId);
      if (!billing.allowed) {
        res.status(403).json({
          error: 'SUBSCRIPTION_SUSPENDED',
          message:
            billing.evaluation.message ??
            'Conta suspensa por falta de renovação da mensalidade.',
        });
        return;
      }

      const target = card.restaurant.settings?.loyaltyTargetOrders ?? 8;
      if (card.stampsCount < target) {
        res.status(400).json({
          error: 'INSUFFICIENT_STAMPS',
          message: `O cliente tem apenas ${card.stampsCount}/${target} carimbos. Ainda não completou a meta.`,
        });
        return;
      }

      const updated = await prisma.loyaltyCard.update({
        where: { id: card.id },
        data: {
          stampsCount: { decrement: target },
          redeemedCount: { increment: 1 },
        },
        select: {
          id: true,
          stampsCount: true,
          redeemedCount: true,
        },
      });

      res.status(200).json({ card: updated });
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao resgatar cartão de fidelidade.',
      });
    }
  });

  router.patch('/:id/status', async (req: AuthenticatedRequest, res: Response) => {
    const idCheck = uuidParamSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'ID do pedido inválido.' });
      return;
    }

    const parsed = updateOrderStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Estado de pedido inválido.' });
      return;
    }

    try {
      const prisma = getPrismaClient();
      const existing = await prisma.order.findUnique({
        where: { id: idCheck.data },
        select: {
          id: true,
          restaurantId: true,
          customerUserId: true,
          orderNumber: true,
          status: true,
          loyaltyAwarded: true,
          restaurant: {
            select: {
              name: true,
              slug: true,
              settings: {
                select: {
                  loyaltyEnabled: true,
                  loyaltyTargetOrders: true,
                  loyaltyRewardText: true,
                },
              },
            },
          },
        },
      });

      if (!existing) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Pedido não encontrado.' });
        return;
      }

      const access = getAuthorizedRestaurantMembership(req.auth!, existing.restaurantId, [
        'RESTAURANT_ADMIN',
        'STAFF',
      ]);
      if (!access.allowed) {
        res.status(403).json({
          error: 'TENANT_ACCESS_DENIED',
          message: 'Sem permissão para actualizar pedidos deste estabelecimento.',
        });
        return;
      }

      if (access.membership?.role === 'STAFF' && !access.membership.canManageOrders) {
        res.status(403).json({
          error: 'STAFF_PERMISSION_DENIED',
          message: 'A sua conta de funcionário não tem permissão para actualizar pedidos.',
        });
        return;
      }

      const billing = await checkRestaurantBillingAccess(prisma, existing.restaurantId);
      if (!billing.allowed) {
        res.status(403).json({
          error: 'SUBSCRIPTION_SUSPENDED',
          message:
            billing.evaluation.message ??
            'Conta suspensa por falta de renovação da mensalidade.',
        });
        return;
      }

      const nextStatus: OrderStatusValue = parsed.data.status;
      const shouldNotify = Boolean(existing.customerUserId && existing.status !== nextStatus);
      const shouldAwardLoyalty = Boolean(
        nextStatus === 'COMPLETED' &&
          existing.customerUserId &&
          !existing.loyaltyAwarded &&
          existing.restaurant.settings?.loyaltyEnabled,
      );

      const txResult = await prisma.$transaction(async (tx) => {
        let earnedStampNote: string | null = null;

        if (shouldAwardLoyalty && existing.customerUserId) {
          const card = await tx.loyaltyCard.upsert({
            where: {
              userId_restaurantId: {
                userId: existing.customerUserId,
                restaurantId: existing.restaurantId,
              },
            },
            update: {
              stampsCount: { increment: 1 },
              lastStampAt: new Date(),
            },
            create: {
              userId: existing.customerUserId,
              restaurantId: existing.restaurantId,
              stampsCount: 1,
              lastStampAt: new Date(),
            },
            select: { stampsCount: true },
          });

          const targetOrders = existing.restaurant.settings?.loyaltyTargetOrders ?? 8;
          if (card.stampsCount >= targetOrders) {
            const reward =
              existing.restaurant.settings?.loyaltyRewardText?.trim() || 'Prémio de fidelidade';
            earnedStampNote = ` Completou ${card.stampsCount}/${targetOrders} carimbos! Já pode resgatar: ${reward}.`;
          } else {
            earnedStampNote = ` Ganhou +1 carimbo de fidelidade (${card.stampsCount}/${targetOrders}).`;
          }
        }

        const updated = await tx.order.update({
          where: { id: existing.id },
          data: {
            status: nextStatus,
            ...(shouldAwardLoyalty ? { loyaltyAwarded: true } : {}),
          },
          select: {
            id: true,
            restaurantId: true,
            customerUserId: true,
            orderNumber: true,
            customerName: true,
            customerPhone: true,
            deliveryAddress: true,
            tableLabel: true,
            fulfillmentType: true,
            deliveryFeeKz: true,
            notes: true,
            totalKz: true,
            status: true,
            sentViaWhatsapp: true,
            loyaltyAwarded: true,
            createdAt: true,
            updatedAt: true,
            items: {
              select: {
                id: true,
                productId: true,
                productName: true,
                selectedOptionsSummary: true,
                unitPriceKz: true,
                quantity: true,
                subtotalKz: true,
              },
            },
          },
        });

        let notification = null;
        if (shouldNotify && existing.customerUserId) {
          const copy = buildOrderStatusNotificationCopy(
            existing.orderNumber,
            existing.restaurant.name,
            nextStatus,
          );
          const finalMessage = earnedStampNote ? `${copy.message}${earnedStampNote}` : copy.message;
          notification = await tx.orderNotification.create({
            data: {
              userId: existing.customerUserId,
              orderId: existing.id,
              restaurantId: existing.restaurantId,
              status: nextStatus,
              title: copy.title,
              message: finalMessage,
            },
            select: {
              id: true,
              userId: true,
              orderId: true,
              restaurantId: true,
              status: true,
              title: true,
              message: true,
              isRead: true,
              createdAt: true,
            },
          });
        }

        return { updated, notification };
      });

      if (txResult.notification) {
        emitOrderAlert({
          id: txResult.notification.id,
          userId: txResult.notification.userId,
          orderId: txResult.notification.orderId,
          restaurantId: txResult.notification.restaurantId,
          restaurantName: existing.restaurant.name,
          restaurantSlug: existing.restaurant.slug,
          orderNumber: existing.orderNumber,
          status: txResult.notification.status,
          title: txResult.notification.title,
          message: txResult.notification.message,
          isRead: txResult.notification.isRead,
          createdAt: txResult.notification.createdAt.toISOString(),
        });
      }

      res.status(200).json({ order: serializeOrder(txResult.updated) });
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao actualizar estado do pedido.',
      });
    }
  });

  return router;
}
