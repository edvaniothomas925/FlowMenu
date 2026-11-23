import { Router } from 'express';
import type { Response } from 'express';
import { getPrismaClient } from '../db/prisma.ts';
import { subscribeOrderAlerts } from '../events/orderAlerts.ts';
import type { OrderAlertEventPayload } from '../events/orderAlerts.ts';
import { requireAuth } from '../middleware/auth.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import { evaluateLoyaltyProgress } from '../../shared/growth.ts';
import {
  createReviewSchema,
  markNotificationsReadSchema,
  uuidParamSchema,
} from '../../shared/validation.ts';

export function createCustomerRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/orders', async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    try {
      const prisma = getPrismaClient();
      const orders = await prisma.order.findMany({
        where: { customerUserId: auth.userId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          restaurantId: true,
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
          createdAt: true,
          updatedAt: true,
          restaurant: {
            select: {
              id: true,
              name: true,
              slug: true,
              logoUrl: true,
              settings: {
                select: {
                  whatsappNumber: true,
                  phone: true,
                },
              },
            },
          },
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
          review: {
            select: {
              id: true,
              rating: true,
              tag: true,
              comment: true,
              createdAt: true,
            },
          },
        },
      });

      res.status(200).json({
        orders: orders.map((order) => ({
          ...order,
          deliveryFeeKz: Number(order.deliveryFeeKz),
          totalKz: Number(order.totalKz),
          items: order.items.map((item) => ({
            ...item,
            unitPriceKz: Number(item.unitPriceKz),
            subtotalKz: Number(item.subtotalKz),
          })),
        })),
      });
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao carregar os seus pedidos.',
      });
    }
  });

  router.get('/loyalty', async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    try {
      const prisma = getPrismaClient();
      const cards = await prisma.loyaltyCard.findMany({
        where: { userId: auth.userId },
        orderBy: { updatedAt: 'desc' },
        select: {
          id: true,
          restaurantId: true,
          stampsCount: true,
          redeemedCount: true,
          lastStampAt: true,
          updatedAt: true,
          restaurant: {
            select: {
              id: true,
              name: true,
              slug: true,
              logoUrl: true,
              status: true,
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

      res.status(200).json({
        loyaltyCards: cards.map((card) => {
          const evalResult = evaluateLoyaltyProgress({
            enabled: Boolean(card.restaurant.settings?.loyaltyEnabled),
            stampsCount: card.stampsCount,
            targetOrders: card.restaurant.settings?.loyaltyTargetOrders ?? 8,
            rewardText: card.restaurant.settings?.loyaltyRewardText ?? null,
          });
          return {
            id: card.id,
            restaurantId: card.restaurantId,
            stampsCount: card.stampsCount,
            redeemedCount: card.redeemedCount,
            lastStampAt: card.lastStampAt ? card.lastStampAt.toISOString() : null,
            restaurant: {
              id: card.restaurant.id,
              name: card.restaurant.name,
              slug: card.restaurant.slug,
              logoUrl: card.restaurant.logoUrl,
            },
            progress: evalResult,
          };
        }),
      });
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao carregar os seus cartões de fidelidade.',
      });
    }
  });

  router.get('/favorites', async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    try {
      const prisma = getPrismaClient();
      const favorites = await prisma.favoriteRestaurant.findMany({
        where: { userId: auth.userId },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          restaurantId: true,
          createdAt: true,
          restaurant: {
            select: {
              id: true,
              name: true,
              slug: true,
              logoUrl: true,
              coverUrl: true,
              status: true,
              settings: {
                select: {
                  city: true,
                  neighborhood: true,
                  isOpenNow: true,
                  acceptsDelivery: true,
                  deliveryFeeKz: true,
                },
              },
            },
          },
        },
      });

      res.status(200).json({
        favorites: favorites.map((fav) => ({
          id: fav.id,
          restaurantId: fav.restaurantId,
          createdAt: fav.createdAt.toISOString(),
          restaurant: {
            ...fav.restaurant,
            settings: fav.restaurant.settings
              ? {
                  ...fav.restaurant.settings,
                  deliveryFeeKz:
                    fav.restaurant.settings.deliveryFeeKz !== null
                      ? Number(fav.restaurant.settings.deliveryFeeKz)
                      : null,
                }
              : null,
          },
        })),
      });
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao carregar restaurantes favoritos.',
      });
    }
  });

  router.post('/favorites/:restaurantId', async (req: AuthenticatedRequest, res: Response) => {
    const idCheck = uuidParamSchema.safeParse(req.params.restaurantId);
    if (!idCheck.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'ID de restaurante inválido.' });
      return;
    }

    const auth = req.auth!;
    try {
      const prisma = getPrismaClient();
      const restaurant = await prisma.restaurant.findUnique({
        where: { id: idCheck.data },
        select: { id: true },
      });
      if (!restaurant) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Restaurante não encontrado.' });
        return;
      }

      await prisma.favoriteRestaurant.upsert({
        where: {
          userId_restaurantId: {
            userId: auth.userId,
            restaurantId: restaurant.id,
          },
        },
        update: {},
        create: {
          userId: auth.userId,
          restaurantId: restaurant.id,
        },
      });

      res.status(200).json({ isFavorite: true, restaurantId: restaurant.id });
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao guardar favorito.',
      });
    }
  });

  router.delete('/favorites/:restaurantId', async (req: AuthenticatedRequest, res: Response) => {
    const idCheck = uuidParamSchema.safeParse(req.params.restaurantId);
    if (!idCheck.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'ID de restaurante inválido.' });
      return;
    }

    const auth = req.auth!;
    try {
      const prisma = getPrismaClient();
      await prisma.favoriteRestaurant.deleteMany({
        where: {
          userId: auth.userId,
          restaurantId: idCheck.data,
        },
      });
      res.status(200).json({ isFavorite: false, restaurantId: idCheck.data });
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao remover favorito.',
      });
    }
  });

  router.post('/reviews', async (req: AuthenticatedRequest, res: Response) => {
    const parsed = createReviewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Dados de avaliação inválidos.',
      });
      return;
    }

    const auth = req.auth!;
    const data = parsed.data;

    try {
      const prisma = getPrismaClient();
      const order = await prisma.order.findUnique({
        where: { id: data.orderId },
        select: {
          id: true,
          customerUserId: true,
          restaurantId: true,
          status: true,
          review: { select: { id: true } },
        },
      });

      if (!order || order.customerUserId !== auth.userId) {
        res.status(404).json({
          error: 'ORDER_NOT_FOUND',
          message: 'Pedido não encontrado na sua conta.',
        });
        return;
      }

      if (order.status !== 'COMPLETED') {
        res.status(400).json({
          error: 'ORDER_NOT_COMPLETED',
          message: 'Só pode avaliar um pedido depois de concluído.',
        });
        return;
      }

      if (order.review) {
        res.status(409).json({
          error: 'REVIEW_EXISTS',
          message: 'Este pedido já foi avaliado. Obrigado pelo seu feedback!',
        });
        return;
      }

      const review = await prisma.review.create({
        data: {
          orderId: order.id,
          userId: auth.userId,
          restaurantId: order.restaurantId,
          rating: data.rating,
          tag: data.tag ? data.tag : null,
          comment: data.comment ? data.comment : null,
        },
        select: {
          id: true,
          rating: true,
          tag: true,
          comment: true,
          createdAt: true,
        },
      });

      res.status(201).json({ review });
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao guardar a sua avaliação.',
      });
    }
  });

  router.get('/notifications', async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    try {
      const prisma = getPrismaClient();
      const [notifications, unreadCount] = await Promise.all([
        prisma.orderNotification.findMany({
          where: { userId: auth.userId },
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
            order: {
              select: {
                orderNumber: true,
              },
            },
            restaurant: {
              select: {
                name: true,
                slug: true,
              },
            },
          },
        }),
        prisma.orderNotification.count({
          where: { userId: auth.userId, isRead: false },
        }),
      ]);

      res.status(200).json({
        notifications: notifications.map((n) => ({
          id: n.id,
          orderId: n.orderId,
          restaurantId: n.restaurantId,
          orderNumber: n.order.orderNumber,
          restaurantName: n.restaurant.name,
          restaurantSlug: n.restaurant.slug,
          status: n.status,
          title: n.title,
          message: n.message,
          isRead: n.isRead,
          createdAt: n.createdAt.toISOString(),
        })),
        unreadCount,
      });
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao consultar notificações.',
      });
    }
  });

  router.patch('/notifications/read', async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    const parsed = markNotificationsReadSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Dados inválidos.',
      });
      return;
    }

    try {
      const prisma = getPrismaClient();
      if (parsed.data.notificationId) {
        await prisma.orderNotification.updateMany({
          where: {
            id: parsed.data.notificationId,
            userId: auth.userId,
          },
          data: { isRead: true },
        });
      } else {
        await prisma.orderNotification.updateMany({
          where: {
            userId: auth.userId,
            isRead: false,
          },
          data: { isRead: true },
        });
      }

      const unreadCount = await prisma.orderNotification.count({
        where: { userId: auth.userId, isRead: false },
      });

      res.status(200).json({ unreadCount });
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao actualizar estado das notificações.',
      });
    }
  });

  router.get('/notifications/stream', (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (eventName: string, data: unknown) => {
      if (res.writableEnded) return;
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    writeEvent('ready', { connected: true });

    const unsubscribe = subscribeOrderAlerts(auth.userId, (payload: OrderAlertEventPayload) => {
      writeEvent('order_alert', payload);
    });

    const heartbeat = setInterval(() => {
      if (!res.writableEnded) {
        res.write(': ping\n\n');
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
      if (!res.writableEnded) {
        res.end();
      }
    });
  });

  return router;
}
