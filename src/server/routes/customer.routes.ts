import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import type { Response } from 'express';
import { ensureCustomerExperienceSchemaOnce } from '../db/customerSchemaSync.ts';
import { getPrismaClient } from '../db/prisma.ts';
import { emitOrderAlert, subscribeUserNotifications } from '../events/orderAlerts.ts';
import type { UnifiedNotificationEventPayload } from '../events/orderAlerts.ts';
import { requireAuth } from '../middleware/auth.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import { hashPassword } from '../security/password.ts';
import { createRateLimiter, getClientIp } from '../security/rateLimit.ts';
import {
  listUnifiedNotificationsForUser,
  markUnifiedNotificationsRead,
  notifyRestaurantMembers,
} from '../services/notifications.ts';
import {
  computeCustomerOrderStats,
  parseStoredOptionIds,
} from '../../shared/customerExperience.ts';
import { evaluateLoyaltyProgress } from '../../shared/growth.ts';
import {
  buildCustomerOrderCancelledRestaurantCopy,
  buildNewReviewNotificationCopy,
} from '../../shared/notifications.ts';
import { buildOrderStatusNotificationCopy } from '../../shared/order.ts';
import {
  createReviewSchema,
  customerAddressSchema,
  customerProfileUpdateSchema,
  markNotificationsReadSchema,
  uuidParamSchema,
} from '../../shared/validation.ts';

const reviewLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 20,
  keyPrefix: 'customer_review',
  message: 'Demasiadas avaliações enviadas em pouco tempo. Aguarde alguns minutos.',
});

const favoriteLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  maxRequests: 60,
  keyPrefix: 'customer_favorite',
  message: 'Demasiadas alterações de favoritos em pouco tempo.',
});

const profileWriteLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: 30,
  keyPrefix: 'customer_profile',
  message: 'Demasiadas alterações de perfil em pouco tempo. Aguarde alguns instantes.',
});

const pinChangeLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 5,
  keyPrefix: 'customer_pin_change',
  keyGenerator: (req) => {
    const userId = (req as AuthenticatedRequest).auth?.userId ?? 'anon';
    return `${userId}:${getClientIp(req)}`;
  },
  message: 'Demasiadas alterações do PIN de segurança em pouco tempo. Aguarde 15 minutos.',
});

const cancelOrderLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 20,
  keyPrefix: 'customer_cancel_order',
  message: 'Demasiados cancelamentos em pouco tempo. Aguarde alguns minutos.',
});

function normalizeFulfillment(val: string | null | undefined): 'ENTREGA' | 'RETIRADA' | 'MESA' {
  if (val === 'RETIRADA' || val === 'MESA') return val;
  return 'ENTREGA';
}

export function createCustomerRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/orders', async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    try {
      const prisma = getPrismaClient();
      await ensureCustomerExperienceSchemaOnce(prisma);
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
          loyaltyAwarded: true,
          loyaltyRewardRedeemed: true,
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
              selectedOptionIds: true,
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

      const serializedOrders = orders.map((order) => ({
        ...order,
        deliveryFeeKz: Number(order.deliveryFeeKz),
        totalKz: Number(order.totalKz),
        items: order.items.map((item) => ({
          ...item,
          selectedOptionIds: parseStoredOptionIds(item.selectedOptionIds),
          unitPriceKz: Number(item.unitPriceKz),
          subtotalKz: Number(item.subtotalKz),
        })),
      }));

      res.status(200).json({
        orders: serializedOrders,
        stats: computeCustomerOrderStats(serializedOrders),
      });
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao carregar os seus pedidos.',
      });
    }
  });

  router.post(
    '/orders/:orderId/cancel',
    cancelOrderLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      const idCheck = uuidParamSchema.safeParse(req.params.orderId);
      if (!idCheck.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: 'ID de pedido inválido.' });
        return;
      }

      const auth = req.auth!;
      try {
        const prisma = getPrismaClient();
        await ensureCustomerExperienceSchemaOnce(prisma);

        const txResult = await prisma.$transaction(async (tx) => {
          const order = await tx.order.findUnique({
            where: { id: idCheck.data },
            select: {
              id: true,
              orderNumber: true,
              customerUserId: true,
              customerName: true,
              restaurantId: true,
              status: true,
              restaurant: {
                select: {
                  name: true,
                  slug: true,
                },
              },
            },
          });

          if (!order || order.customerUserId !== auth.userId) {
            return { kind: 'NOT_FOUND' as const };
          }

          if (order.status !== 'PENDING') {
            return { kind: 'CONFLICT' as const, status: order.status };
          }

          const updated = await tx.order.updateMany({
            where: {
              id: order.id,
              customerUserId: auth.userId,
              status: 'PENDING',
            },
            data: { status: 'CANCELLED' },
          });

          if (updated.count === 0) {
            return { kind: 'CONFLICT' as const };
          }

          const copy = buildOrderStatusNotificationCopy(
            order.orderNumber,
            order.restaurant.name,
            'CANCELLED',
          );

          const customerNotif = await tx.orderNotification.create({
            data: {
              userId: auth.userId,
              orderId: order.id,
              restaurantId: order.restaurantId,
              status: 'CANCELLED',
              title: copy.title,
              message: copy.message,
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

          return {
            kind: 'CANCELLED' as const,
            order,
            customerNotif,
          };
        });

        if (txResult.kind === 'NOT_FOUND') {
          res.status(404).json({
            error: 'ORDER_NOT_FOUND',
            message: 'Pedido não encontrado na sua conta.',
          });
          return;
        }

        if (txResult.kind === 'CONFLICT') {
          res.status(409).json({
            error: 'ORDER_CANNOT_BE_CANCELLED',
            message:
              'Este pedido já começou a ser tratado pelo restaurante e não pode ser cancelado aqui. Contacte pelo WhatsApp.',
          });
          return;
        }

        emitOrderAlert({
          id: txResult.customerNotif.id,
          userId: txResult.customerNotif.userId,
          orderId: txResult.customerNotif.orderId,
          restaurantId: txResult.customerNotif.restaurantId,
          restaurantName: txResult.order.restaurant.name,
          restaurantSlug: txResult.order.restaurant.slug,
          orderNumber: txResult.order.orderNumber,
          status: 'CANCELLED',
          title: txResult.customerNotif.title,
          message: txResult.customerNotif.message,
          isRead: false,
          createdAt: txResult.customerNotif.createdAt.toISOString(),
        });

        const restCopy = buildCustomerOrderCancelledRestaurantCopy({
          restaurantName: txResult.order.restaurant.name,
          orderNumber: txResult.order.orderNumber,
          customerName: txResult.order.customerName,
        });
        await notifyRestaurantMembers({
          prisma,
          restaurantId: txResult.order.restaurantId,
          restaurantName: txResult.order.restaurant.name,
          restaurantSlug: txResult.order.restaurant.slug,
          requireOrderPermission: true,
          category: 'ORDER_STATUS',
          title: restCopy.title,
          message: restCopy.message,
          actionPath: '/painel?secao=orders',
          referenceId: txResult.order.id,
        });

        res.status(200).json({
          orderId: txResult.order.id,
          status: 'CANCELLED',
        });
      } catch {
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao cancelar o pedido.',
        });
      }
    },
  );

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

  router.post(
    '/favorites/:restaurantId',
    favoriteLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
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

  router.delete(
    '/favorites/:restaurantId',
    favoriteLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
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

  router.get('/profile', async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    try {
      const prisma = getPrismaClient();
      await ensureCustomerExperienceSchemaOnce(prisma);

      const [userRecord, addresses] = await Promise.all([
        prisma.user.findUnique({
          where: { id: auth.userId },
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            authProvider: true,
            pinHash: true,
            defaultFulfillment: true,
            defaultPaymentMethod: true,
            defaultOrderNotes: true,
          },
        }),
        prisma.customerAddress.findMany({
          where: { userId: auth.userId },
          orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
          take: 10,
          select: {
            id: true,
            label: true,
            addressLine: true,
            referencePoint: true,
            latitude: true,
            longitude: true,
            isDefault: true,
            createdAt: true,
            updatedAt: true,
          },
        }),
      ]);

      if (!userRecord) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Perfil não encontrado.' });
        return;
      }

      res.status(200).json({
        profile: {
          id: userRecord.id,
          name: userRecord.name,
          email: userRecord.email,
          phone: userRecord.phone,
          authProvider: userRecord.authProvider,
          hasPin: Boolean(userRecord.pinHash),
          defaultFulfillment: normalizeFulfillment(userRecord.defaultFulfillment),
          defaultPaymentMethod: userRecord.defaultPaymentMethod,
          defaultOrderNotes: userRecord.defaultOrderNotes,
        },
        addresses: addresses.map((addr) => ({
          ...addr,
          createdAt: addr.createdAt.toISOString(),
          updatedAt: addr.updatedAt.toISOString(),
        })),
      });
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao carregar o seu perfil e moradas.',
      });
    }
  });

  router.patch(
    '/profile',
    profileWriteLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = customerProfileUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Dados de perfil inválidos.',
        });
        return;
      }

      const auth = req.auth!;
      const data = parsed.data;
      const incomingPin = data.pin?.trim() ?? '';

      if (incomingPin.length > 0) {
        let pinAllowed = false;
        pinChangeLimiter(req, res, () => {
          pinAllowed = true;
        });
        if (!pinAllowed) {
          return;
        }
      }

      try {
        const prisma = getPrismaClient();
        await ensureCustomerExperienceSchemaOnce(prisma);

        const nextPinHash = incomingPin.length > 0 ? await hashPassword(incomingPin) : undefined;

        const updated = await prisma.user.update({
          where: { id: auth.userId },
          data: {
            name: data.name,
            phone: data.phone ? data.phone : null,
            defaultFulfillment: data.defaultFulfillment,
            defaultPaymentMethod: data.defaultPaymentMethod ?? null,
            defaultOrderNotes: data.defaultOrderNotes ? data.defaultOrderNotes : null,
            ...(nextPinHash ? { pinHash: nextPinHash } : {}),
          },
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            authProvider: true,
            pinHash: true,
            defaultFulfillment: true,
            defaultPaymentMethod: true,
            defaultOrderNotes: true,
          },
        });

        res.status(200).json({
          profile: {
            id: updated.id,
            name: updated.name,
            email: updated.email,
            phone: updated.phone,
            authProvider: updated.authProvider,
            hasPin: Boolean(updated.pinHash),
            defaultFulfillment: normalizeFulfillment(updated.defaultFulfillment),
            defaultPaymentMethod: updated.defaultPaymentMethod,
            defaultOrderNotes: updated.defaultOrderNotes,
          },
        });
      } catch {
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao guardar o perfil.',
        });
      }
    },
  );

  router.post(
    '/addresses',
    profileWriteLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = customerAddressSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Dados da morada inválidos.',
        });
        return;
      }

      const auth = req.auth!;
      const data = parsed.data;

      try {
        const prisma = getPrismaClient();
        await ensureCustomerExperienceSchemaOnce(prisma);

        const existingCount = await prisma.customerAddress.count({
          where: { userId: auth.userId },
        });
        if (existingCount >= 10) {
          res.status(400).json({
            error: 'ADDRESS_LIMIT_REACHED',
            message: 'Pode guardar no máximo 10 moradas na sua conta.',
          });
          return;
        }

        const makeDefault = Boolean(data.isDefault) || existingCount === 0;

        const created = await prisma.$transaction(async (tx) => {
          if (makeDefault) {
            await tx.customerAddress.updateMany({
              where: { userId: auth.userId },
              data: { isDefault: false },
            });
          }

          return tx.customerAddress.create({
            data: {
              id: randomUUID(),
              userId: auth.userId,
              label: data.label,
              addressLine: data.addressLine,
              referencePoint: data.referencePoint ? data.referencePoint : null,
              latitude: data.latitude ?? null,
              longitude: data.longitude ?? null,
              isDefault: makeDefault,
            },
            select: {
              id: true,
              label: true,
              addressLine: true,
              referencePoint: true,
              latitude: true,
              longitude: true,
              isDefault: true,
              createdAt: true,
              updatedAt: true,
            },
          });
        });

        res.status(201).json({
          address: {
            ...created,
            createdAt: created.createdAt.toISOString(),
            updatedAt: created.updatedAt.toISOString(),
          },
        });
      } catch {
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao guardar a morada.',
        });
      }
    },
  );

  router.patch(
    '/addresses/:addressId',
    profileWriteLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      const idCheck = uuidParamSchema.safeParse(req.params.addressId);
      if (!idCheck.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: 'ID de morada inválido.' });
        return;
      }

      const parsed = customerAddressSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Dados da morada inválidos.',
        });
        return;
      }

      const auth = req.auth!;
      const data = parsed.data;

      try {
        const prisma = getPrismaClient();
        await ensureCustomerExperienceSchemaOnce(prisma);

        const updated = await prisma.$transaction(async (tx) => {
          const existing = await tx.customerAddress.findFirst({
            where: { id: idCheck.data, userId: auth.userId },
            select: { id: true, isDefault: true },
          });
          if (!existing) return null;

          const makeDefault = data.isDefault ?? existing.isDefault;
          if (makeDefault) {
            await tx.customerAddress.updateMany({
              where: { userId: auth.userId },
              data: { isDefault: false },
            });
          }

          return tx.customerAddress.update({
            where: { id: existing.id },
            data: {
              label: data.label,
              addressLine: data.addressLine,
              referencePoint: data.referencePoint ? data.referencePoint : null,
              latitude: data.latitude ?? null,
              longitude: data.longitude ?? null,
              isDefault: makeDefault,
            },
            select: {
              id: true,
              label: true,
              addressLine: true,
              referencePoint: true,
              latitude: true,
              longitude: true,
              isDefault: true,
              createdAt: true,
              updatedAt: true,
            },
          });
        });

        if (!updated) {
          res.status(404).json({ error: 'NOT_FOUND', message: 'Morada não encontrada.' });
          return;
        }

        res.status(200).json({
          address: {
            ...updated,
            createdAt: updated.createdAt.toISOString(),
            updatedAt: updated.updatedAt.toISOString(),
          },
        });
      } catch {
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao actualizar morada.',
        });
      }
    },
  );

  router.delete(
    '/addresses/:addressId',
    profileWriteLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      const idCheck = uuidParamSchema.safeParse(req.params.addressId);
      if (!idCheck.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: 'ID de morada inválido.' });
        return;
      }

      const auth = req.auth!;
      try {
        const prisma = getPrismaClient();
        await ensureCustomerExperienceSchemaOnce(prisma);

        const deleted = await prisma.$transaction(async (tx) => {
          const existing = await tx.customerAddress.findFirst({
            where: { id: idCheck.data, userId: auth.userId },
            select: { id: true, isDefault: true },
          });
          if (!existing) return false;

          await tx.customerAddress.delete({ where: { id: existing.id } });

          if (existing.isDefault) {
            const nextDefault = await tx.customerAddress.findFirst({
              where: { userId: auth.userId },
              orderBy: { updatedAt: 'desc' },
              select: { id: true },
            });
            if (nextDefault) {
              await tx.customerAddress.update({
                where: { id: nextDefault.id },
                data: { isDefault: true },
              });
            }
          }
          return true;
        });

        if (!deleted) {
          res.status(404).json({ error: 'NOT_FOUND', message: 'Morada não encontrada.' });
          return;
        }

        res.status(200).json({ deleted: true, addressId: idCheck.data });
      } catch {
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao eliminar morada.',
        });
      }
    },
  );

  router.get('/favorite-products', async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    try {
      const prisma = getPrismaClient();
      await ensureCustomerExperienceSchemaOnce(prisma);

      const rows = await prisma.favoriteProduct.findMany({
        where: { userId: auth.userId },
        orderBy: { createdAt: 'desc' },
        take: 40,
        select: {
          id: true,
          productId: true,
          restaurantId: true,
          createdAt: true,
          product: {
            select: {
              id: true,
              name: true,
              description: true,
              priceKz: true,
              promoPriceKz: true,
              imageUrl: true,
              isAvailable: true,
            },
          },
          restaurant: {
            select: {
              id: true,
              name: true,
              slug: true,
            },
          },
        },
      });

      res.status(200).json({
        favoriteProducts: rows.map((row) => ({
          id: row.id,
          productId: row.productId,
          restaurantId: row.restaurantId,
          createdAt: row.createdAt.toISOString(),
          product: {
            ...row.product,
            priceKz: Number(row.product.priceKz),
            promoPriceKz:
              row.product.promoPriceKz !== null ? Number(row.product.promoPriceKz) : null,
          },
          restaurant: row.restaurant,
        })),
      });
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao carregar pratos favoritos.',
      });
    }
  });

  router.post(
    '/favorite-products/:productId',
    favoriteLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      const idCheck = uuidParamSchema.safeParse(req.params.productId);
      if (!idCheck.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: 'ID de prato inválido.' });
        return;
      }

      const auth = req.auth!;
      try {
        const prisma = getPrismaClient();
        await ensureCustomerExperienceSchemaOnce(prisma);

        const product = await prisma.product.findUnique({
          where: { id: idCheck.data },
          select: {
            id: true,
            restaurantId: true,
            restaurant: { select: { status: true } },
          },
        });
        if (!product || product.restaurant.status === 'SUSPENDED') {
          res.status(404).json({ error: 'NOT_FOUND', message: 'Prato não encontrado.' });
          return;
        }

        await prisma.favoriteProduct.upsert({
          where: {
            userId_productId: {
              userId: auth.userId,
              productId: product.id,
            },
          },
          update: {},
          create: {
            id: randomUUID(),
            userId: auth.userId,
            restaurantId: product.restaurantId,
            productId: product.id,
          },
        });

        res.status(200).json({ isFavorite: true, productId: product.id });
      } catch {
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao guardar prato favorito.',
        });
      }
    },
  );

  router.delete(
    '/favorite-products/:productId',
    favoriteLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      const idCheck = uuidParamSchema.safeParse(req.params.productId);
      if (!idCheck.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: 'ID de prato inválido.' });
        return;
      }

      const auth = req.auth!;
      try {
        const prisma = getPrismaClient();
        await ensureCustomerExperienceSchemaOnce(prisma);

        await prisma.favoriteProduct.deleteMany({
          where: {
            userId: auth.userId,
            productId: idCheck.data,
          },
        });

        res.status(200).json({ isFavorite: false, productId: idCheck.data });
      } catch {
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao remover prato favorito.',
        });
      }
    },
  );

  router.post('/reviews', reviewLimiter, async (req: AuthenticatedRequest, res: Response) => {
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
          orderNumber: true,
          customerUserId: true,
          restaurantId: true,
          status: true,
          review: { select: { id: true } },
          restaurant: { select: { name: true, slug: true } },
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

      const copy = buildNewReviewNotificationCopy({
        restaurantName: order.restaurant.name,
        orderNumber: order.orderNumber,
        customerName: auth.name,
        rating: review.rating,
        comment: review.comment,
      });
      await notifyRestaurantMembers({
        prisma,
        restaurantId: order.restaurantId,
        restaurantName: order.restaurant.name,
        restaurantSlug: order.restaurant.slug,
        roles: ['RESTAURANT_ADMIN'],
        category: 'NEW_REVIEW',
        title: copy.title,
        message: copy.message,
        actionPath: '/painel?secao=overview',
        referenceId: review.id,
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
      const result = await listUnifiedNotificationsForUser(prisma, auth.userId);
      res.status(200).json(result);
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
      const result = await markUnifiedNotificationsRead(
        prisma,
        auth.userId,
        parsed.data.notificationId,
      );
      res.status(200).json(result);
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

    const unsubscribe = subscribeUserNotifications(
      auth.userId,
      (payload: UnifiedNotificationEventPayload) => {
        writeEvent('notification', payload);
        if (payload.category === 'ORDER_STATUS') {
          writeEvent('order_alert', payload);
        }
      },
    );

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
