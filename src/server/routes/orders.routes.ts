import { Router } from 'express';
import type { Response } from 'express';
import { getPrismaClient } from '../db/prisma.ts';
import { emitOrderAlert, emitTableCallStatus } from '../events/orderAlerts.ts';
import { requireAuth } from '../middleware/auth.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import {
  requirePlanFeature,
  requireResourcePlanContext,
  requireRestaurantPlanContext,
} from '../middleware/planGate.ts';
import { dispatchSystemNotifications } from '../services/notifications.ts';
import { computeRestaurantAnalytics, evaluateLoyaltyProgress } from '../../shared/growth.ts';
import {
  buildLoyaltyRedeemedNotificationCopy,
  buildTableCallResolvedCopy,
} from '../../shared/notifications.ts';
import { buildOrderStatusNotificationCopy } from '../../shared/order.ts';
import type { OrderStatusValue } from '../../shared/order.ts';
import { updateOrderStatusSchema } from '../../shared/validation.ts';

function maskEmailForStaff(email: string): string {
  const atIndex = email.indexOf('@');
  if (atIndex <= 1) {
    return '***';
  }
  const local = email.slice(0, atIndex);
  const domain = email.slice(atIndex);
  return `${local.slice(0, 2)}***${domain}`;
}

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
  loyaltyRewardRedeemed: boolean;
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

  router.get(
    '/',
    requireRestaurantPlanContext({
      source: 'query',
      allowedRoles: ['RESTAURANT_ADMIN', 'STAFF'],
      staffPermission: 'canManageOrders',
      accessDeniedMessage: 'Sem permissão para consultar pedidos deste estabelecimento.',
      staffDeniedMessage: 'A sua conta de funcionário não tem permissão para gerir pedidos.',
    }),
    requirePlanFeature('whatsappCartOrders'),
    async (req: AuthenticatedRequest, res: Response) => {
      const restaurantId = req.restaurantBilling!.restaurantId;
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
            loyaltyRewardRedeemed: true,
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
    },
  );

  router.get(
    '/analytics',
    requireRestaurantPlanContext({
      source: 'query',
      allowedRoles: ['RESTAURANT_ADMIN', 'STAFF'],
      staffPermission: 'canManageOrders',
      accessDeniedMessage: 'Sem permissão para consultar análises deste estabelecimento.',
      staffDeniedMessage: 'A sua conta de funcionário não tem permissão para gerir pedidos.',
    }),
    requirePlanFeature('financialAnalytics'),
    async (req: AuthenticatedRequest, res: Response) => {
      const restaurantId = req.restaurantBilling!.restaurantId;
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

        const isStaffOnly = req.restaurantMembership?.role === 'STAFF';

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
            user: {
              id: card.user.id,
              name: card.user.name,
              email: isStaffOnly ? maskEmailForStaff(card.user.email) : card.user.email,
              phone: card.user.phone,
            },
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
    },
  );

  router.get(
    '/table-calls',
    requireRestaurantPlanContext({
      source: 'query',
      allowedRoles: ['RESTAURANT_ADMIN', 'STAFF'],
      staffPermission: 'canManageOrders',
      accessDeniedMessage: 'Sem permissão para consultar chamadas de mesa.',
      staffDeniedMessage:
        'A sua conta de funcionário não tem permissão para gerir mesas e pedidos.',
    }),
    requirePlanFeature('tableCalls'),
    async (req: AuthenticatedRequest, res: Response) => {
      const restaurantId = req.restaurantBilling!.restaurantId;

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
    },
  );

  router.patch(
    '/table-calls/:id',
    requireResourcePlanContext({
      invalidIdMessage: 'ID da chamada inválido.',
      notFoundMessage: 'Chamada de mesa não encontrada.',
      resolveResource: (prisma, id) =>
        prisma.tableCall.findUnique({
          where: { id },
          select: {
            id: true,
            restaurantId: true,
            customerUserId: true,
            tableLabel: true,
            callType: true,
            restaurant: {
              select: {
                name: true,
                slug: true,
              },
            },
          },
        }),
      allowedRoles: ['RESTAURANT_ADMIN', 'STAFF'],
      staffPermission: 'canManageOrders',
      requireActiveBilling: true,
      requiredFeatures: ['tableCalls'],
      accessDeniedMessage: 'Sem permissão para atender esta chamada.',
      staffDeniedMessage: 'A sua conta não tem permissão para gerir mesas.',
    }),
    async (req: AuthenticatedRequest, res: Response) => {
      const existing = req.resolvedResource as {
        id: string;
        restaurantId: string;
        customerUserId: string | null;
        tableLabel: string;
        callType: 'CHAMAR_EMPREGADO' | 'PEDIR_CONTA';
        restaurant: { name: string; slug: string };
      };

      try {
        const prisma = getPrismaClient();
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

        emitTableCallStatus({
          id: updated.id,
          restaurantId: updated.restaurantId,
          tableLabel: updated.tableLabel,
          callType: updated.callType,
          status: 'RESOLVED',
          resolvedAt: updated.resolvedAt ? updated.resolvedAt.toISOString() : null,
        });

        if (existing.customerUserId) {
          const copy = buildTableCallResolvedCopy({
            restaurantName: existing.restaurant.name,
            tableLabel: updated.tableLabel,
            callType: updated.callType,
          });
          await dispatchSystemNotifications({
            prisma,
            userIds: [existing.customerUserId],
            restaurantId: existing.restaurantId,
            restaurantName: existing.restaurant.name,
            restaurantSlug: existing.restaurant.slug,
            category: 'TABLE_CALL_RESOLVED',
            audience: 'CUSTOMER',
            title: copy.title,
            message: copy.message,
            actionPath: `/menu/${existing.restaurant.slug}`,
            referenceId: updated.id,
          });
        }

        res.status(200).json({ tableCall: updated });
      } catch {
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao marcar chamada como atendida.',
        });
      }
    },
  );

  router.post(
    '/loyalty/:cardId/redeem',
    requireResourcePlanContext({
      paramName: 'cardId',
      invalidIdMessage: 'ID do cartão inválido.',
      notFoundMessage: 'Cartão de fidelidade não encontrado.',
      resolveResource: (prisma, id) =>
        prisma.loyaltyCard.findUnique({
          where: { id },
          select: {
            id: true,
            userId: true,
            restaurantId: true,
            stampsCount: true,
            redeemedCount: true,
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
        }),
      allowedRoles: ['RESTAURANT_ADMIN', 'STAFF'],
      staffPermission: 'canManageOrders',
      requireActiveBilling: true,
      requiredFeatures: ['loyaltyProgram'],
      accessDeniedMessage: 'Sem permissão para resgatar prémios deste restaurante.',
      staffDeniedMessage: 'A sua conta de funcionário não tem permissão para gerir pedidos.',
    }),
    async (req: AuthenticatedRequest, res: Response) => {
      const card = req.resolvedResource as {
        id: string;
        userId: string;
        restaurantId: string;
        stampsCount: number;
        redeemedCount: number;
        restaurant: {
          name: string;
          slug: string;
          settings: {
            loyaltyEnabled: boolean;
            loyaltyTargetOrders: number;
            loyaltyRewardText: string | null;
          } | null;
        };
      };

      if (!card.restaurant.settings?.loyaltyEnabled) {
        res.status(400).json({
          error: 'LOYALTY_UNAVAILABLE',
          message: 'O programa de fidelidade não está activo neste estabelecimento.',
        });
        return;
      }

      const target = Math.max(2, card.restaurant.settings?.loyaltyTargetOrders ?? 8);
      if (card.stampsCount < target) {
        res.status(400).json({
          error: 'INSUFFICIENT_STAMPS',
          message: `O cliente tem apenas ${card.stampsCount}/${target} carimbos. Ainda não completou a meta.`,
        });
        return;
      }

      try {
        const prisma = getPrismaClient();
        const updated = await prisma.$transaction(async (tx) => {
          const claim = await tx.loyaltyCard.updateMany({
            where: {
              id: card.id,
              restaurantId: card.restaurantId,
              stampsCount: { gte: target },
            },
            data: {
              stampsCount: { decrement: target },
              redeemedCount: { increment: 1 },
            },
          });

          if (claim.count === 0) {
            return null;
          }

          return tx.loyaltyCard.findUnique({
            where: { id: card.id },
            select: {
              id: true,
              stampsCount: true,
              redeemedCount: true,
            },
          });
        });

        if (!updated) {
          res.status(400).json({
            error: 'INSUFFICIENT_STAMPS',
            message: 'Saldo de carimbos insuficiente para resgatar o prémio.',
          });
          return;
        }

        const copy = buildLoyaltyRedeemedNotificationCopy({
          restaurantName: card.restaurant.name,
          rewardText: card.restaurant.settings?.loyaltyRewardText ?? null,
        });
        await dispatchSystemNotifications({
          prisma,
          userIds: [card.userId],
          restaurantId: card.restaurantId,
          restaurantName: card.restaurant.name,
          restaurantSlug: card.restaurant.slug,
          category: 'LOYALTY_REWARD',
          audience: 'CUSTOMER',
          title: copy.title,
          message: copy.message,
          actionPath: '/meus-pedidos',
          referenceId: card.id,
        });

        res.status(200).json({ card: updated });
      } catch {
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao resgatar cartão de fidelidade.',
        });
      }
    },
  );

  router.patch(
    '/:id/status',
    requireResourcePlanContext({
      invalidIdMessage: 'ID do pedido inválido.',
      notFoundMessage: 'Pedido não encontrado.',
      resolveResource: (prisma, id) =>
        prisma.order.findUnique({
          where: { id },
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
        }),
      allowedRoles: ['RESTAURANT_ADMIN', 'STAFF'],
      staffPermission: 'canManageOrders',
      requireActiveBilling: true,
      requiredFeatures: ['whatsappCartOrders'],
      accessDeniedMessage: 'Sem permissão para actualizar pedidos deste estabelecimento.',
      staffDeniedMessage: 'A sua conta de funcionário não tem permissão para actualizar pedidos.',
    }),
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = updateOrderStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Estado de pedido inválido.' });
        return;
      }

      const existing = req.resolvedResource as {
        id: string;
        restaurantId: string;
        customerUserId: string | null;
        orderNumber: string;
        status: string;
        loyaltyAwarded: boolean;
        restaurant: {
          name: string;
          slug: string;
          settings: {
            loyaltyEnabled: boolean;
            loyaltyTargetOrders: number;
            loyaltyRewardText: string | null;
          } | null;
        };
      };

      try {
        const prisma = getPrismaClient();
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
        let loyaltyAwardedNow = false;

        if (shouldAwardLoyalty && existing.customerUserId) {
          const claimAward = await tx.order.updateMany({
            where: {
              id: existing.id,
              restaurantId: existing.restaurantId,
              loyaltyAwarded: false,
            },
            data: {
              status: nextStatus,
              loyaltyAwarded: true,
            },
          });

          if (claimAward.count > 0) {
            loyaltyAwardedNow = true;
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

            const targetOrders = Math.max(2, existing.restaurant.settings?.loyaltyTargetOrders ?? 8);
            if (card.stampsCount >= targetOrders) {
              const reward =
                existing.restaurant.settings?.loyaltyRewardText?.trim() || 'Prémio de fidelidade';
              earnedStampNote = ` Completou ${card.stampsCount}/${targetOrders} carimbos! Já pode resgatar: ${reward}.`;
            } else {
              earnedStampNote = ` Ganhou +1 carimbo de fidelidade (${card.stampsCount}/${targetOrders}).`;
            }
          }
        }

        const orderSelect = {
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
          loyaltyRewardRedeemed: true,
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
        } as const;

        const updated = loyaltyAwardedNow
          ? await tx.order.findUniqueOrThrow({
              where: { id: existing.id },
              select: orderSelect,
            })
          : await tx.order.update({
              where: { id: existing.id },
              data: {
                status: nextStatus,
              },
              select: orderSelect,
            });

        let notification = null;
        if (shouldNotify && existing.customerUserId && (!shouldAwardLoyalty || loyaltyAwardedNow)) {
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
