import crypto from 'node:crypto';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import { Router } from 'express';
import type { Request, Response } from 'express';
import { parseServerEnv, resolveJwtSecret } from '../config/env.ts';
import { ensureAuthSchemaOnce } from '../db/authSchemaSync.ts';
import { ensureCustomerExperienceSchemaOnce } from '../db/customerSchemaSync.ts';
import { getPrismaClient } from '../db/prisma.ts';
import { ensureRestaurantPaymentColumnsOnce } from '../db/paymentSchemaSync.ts';
import { emitOrderAlert, subscribeTableCallStatus } from '../events/orderAlerts.ts';
import { openBoundedSseStream } from '../events/sseStream.ts';
import { extractBearerToken } from '../middleware/auth.ts';
import {
  requirePublicSlugPlanAccess,
  type PublicSlugRequest,
} from '../middleware/planGate.ts';
import { isTokenRevokedPersisted, verifyAccessToken } from '../security/jwt.ts';
import { logServerError } from '../security/logger.ts';
import { createDistributedRateLimiter } from '../security/rateLimit.ts';
import { dispatchSystemNotifications, notifyRestaurantMembers } from '../services/notifications.ts';
import {
  resolveLoadedRestaurantBillingAccess,
  syncExpiredSubscriptions,
} from '../services/subscriptionEnforcement.ts';
import {
  computeOpenTableTabSummary,
  extractHabitualProductIds,
  parseStoredOptionIds,
} from '../../shared/customerExperience.ts';
import {
  DEFAULT_THEME_VALUES,
  getPlanEntitlements,
  resolveEffectivePlan,
} from '../../shared/planFeatures.ts';
import {
  buildCustomerPinMapsUrl,
  calculateDistanceKm,
  isValidLatitude,
  isValidLongitude,
} from '../../shared/geo.ts';
import { evaluateLoyaltyProgress, isSponsorActive } from '../../shared/growth.ts';
import {
  buildLoyaltyRedeemedOnOrderCopy,
  buildNewOrderRestaurantNotificationCopy,
  buildTableCallNotificationCopy,
} from '../../shared/notifications.ts';
import {
  buildOrderStatusNotificationCopy,
  buildWhatsappClickToChatUrl,
  computeOrderSummary,
  formatWhatsappOrderMessage,
  normalizeWhatsappNumber,
} from '../../shared/order.ts';
import type { AuthoritativeProductInfo, FulfillmentType, OrderStatusValue } from '../../shared/order.ts';
import { parseProductOptionGroups } from '../../shared/productOptions.ts';
import {
  createPublicOrderSchema,
  createTableCallSchema,
  diagnosticLeadSchema,
  SLUG_REGEX,
  uuidParamSchema,
} from '../../shared/validation.ts';

const publicOrderLimiter = createDistributedRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 25,
  keyPrefix: 'public_order',
  message: 'Demasiados pedidos enviados em pouco tempo. Aguarde alguns minutos.',
});

const publicTableCallLimiter = createDistributedRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 20,
  keyPrefix: 'public_table_call',
  message: 'Demasiados pedidos de atendimento em pouco tempo. Aguarde alguns instantes.',
});

const diagnosticLeadLimiter = createDistributedRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 15,
  keyPrefix: 'public_diagnostic_lead',
  message: 'Demasiados envios de diagnóstico em pouco tempo. Aguarde alguns minutos.',
});

const IDEMPOTENCY_KEY_REGEX = /^[a-zA-Z0-9_-]{8,80}$/;
const ORDER_DEDUPE_WINDOW_MS = 12 * 1000;
const ORDER_IDEMPOTENCY_TTL_MS = 2 * 60 * 1000;
const publicOrderIdempotencyCache = new Map<
  string,
  { orderId: string; fingerprint: string; expiresAt: number }
>();

function prunePublicOrderIdempotencyCache(now = Date.now()): void {
  for (const [key, entry] of publicOrderIdempotencyCache.entries()) {
    if (entry.expiresAt <= now) {
      publicOrderIdempotencyCache.delete(key);
    }
  }
  while (publicOrderIdempotencyCache.size >= 500) {
    const oldestKey = publicOrderIdempotencyCache.keys().next().value;
    if (!oldestKey) break;
    publicOrderIdempotencyCache.delete(oldestKey);
  }
}

function buildPublicOrderFingerprint(params: {
  restaurantId: string;
  customerUserId: string | null;
  customerName: string;
  customerPhone: string | null;
  fulfillmentType: string;
  tableLabel: string | null;
  deliveryAddress: string | null;
  notes: string | null;
  grandTotalKz: number;
  redeemLoyaltyReward: boolean;
  lines: ReadonlyArray<{ productId: string; quantity: number; selectedOptionIds: readonly string[] }>;
}): string {
  const canonicalLines = params.lines.map((line) => ({
    productId: line.productId,
    quantity: line.quantity,
    selectedOptionIds: [...line.selectedOptionIds].sort(),
  }));
  return crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        restaurantId: params.restaurantId,
        customerUserId: params.customerUserId,
        customerName: params.customerName,
        customerPhone: params.customerPhone,
        fulfillmentType: params.fulfillmentType,
        tableLabel: params.tableLabel,
        deliveryAddress: params.deliveryAddress,
        notes: params.notes,
        grandTotalKz: params.grandTotalKz.toFixed(2),
        redeemLoyaltyReward: params.redeemLoyaltyReward,
        lines: canonicalLines,
      }),
    )
    .digest('hex');
}

function doesOrderMatchLines(
  orderItems: ReadonlyArray<{
    productId: string | null;
    quantity: number;
    selectedOptionIds?: unknown;
  }>,
  expectedLines: ReadonlyArray<{
    productId: string;
    quantity: number;
    selectedOptionIds: readonly string[];
  }>,
): boolean {
  if (orderItems.length !== expectedLines.length) return false;
  for (let i = 0; i < expectedLines.length; i += 1) {
    const expected = expectedLines[i];
    const actual = orderItems[i];
    if (!actual) return false;
    if (actual.productId !== expected.productId || actual.quantity !== expected.quantity) {
      return false;
    }
    const actualOpts = [...parseStoredOptionIds(actual.selectedOptionIds)].sort();
    const expectedOpts = [...expected.selectedOptionIds].sort();
    if (actualOpts.length !== expectedOpts.length) return false;
    for (let j = 0; j < expectedOpts.length; j += 1) {
      if (actualOpts[j] !== expectedOpts[j]) return false;
    }
  }
  return true;
}

export interface PublicRouterDeps {
  getPrisma?: () => PrismaClient;
  isDatabaseConfigured?: () => boolean;
}

export function createPublicRouter(deps: PublicRouterDeps = {}): Router {
  const getPrisma = deps.getPrisma ?? getPrismaClient;
  const router = Router();

  router.get('/menus', async (req: Request, res: Response) => {
    const env = parseServerEnv(process.env);
    if (!env.databaseConfigured) {
      res.status(200).json({
        restaurants: [],
        facets: { cities: [], neighborhoods: [] },
        databaseConfigured: false,
      });
      return;
    }

    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const city = typeof req.query.city === 'string' ? req.query.city.trim() : '';
    const neighborhood =
      typeof req.query.neighborhood === 'string' ? req.query.neighborhood.trim() : '';
    const deliveryOnly = req.query.deliveryOnly === 'true';
    const openOnly = req.query.openOnly === 'true';

    const rawLat = typeof req.query.lat === 'string' ? Number(req.query.lat) : Number.NaN;
    const rawLng = typeof req.query.lng === 'string' ? Number(req.query.lng) : Number.NaN;
    const hasUserCoords = isValidLatitude(rawLat) && isValidLongitude(rawLng);

    const rawMaxDist =
      typeof req.query.maxDistanceKm === 'string' ? Number(req.query.maxDistanceKm) : Number.NaN;
    const maxDistanceKm =
      Number.isFinite(rawMaxDist) && rawMaxDist > 0 && rawMaxDist <= 500 ? rawMaxDist : null;

    const sortParam = typeof req.query.sort === 'string' ? req.query.sort : '';
    const sortMode: 'distance' | 'recent' | 'fee' =
      sortParam === 'fee'
        ? 'fee'
        : sortParam === 'recent'
          ? 'recent'
          : hasUserCoords || sortParam === 'distance'
            ? 'distance'
            : 'recent';

    const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : Number.NaN;
    const limit = Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(48, Math.trunc(rawLimit)))
      : 24;
    const rawOffset = typeof req.query.offset === 'string' ? Number(req.query.offset) : Number.NaN;
    const offset = Number.isFinite(rawOffset)
      ? Math.max(0, Math.min(1000, Math.trunc(rawOffset)))
      : 0;

    try {
      const prisma = getPrismaClient();
      await syncExpiredSubscriptions(prisma);

      const whereClause: Record<string, unknown> = {
        status: { not: 'SUSPENDED' },
        menus: {
          some: { isPublished: true },
        },
      };

      if (search) {
        whereClause.OR = [
          { name: { contains: search, mode: 'insensitive' } },
          { description: { contains: search, mode: 'insensitive' } },
          { settings: { is: { city: { contains: search, mode: 'insensitive' } } } },
          { settings: { is: { neighborhood: { contains: search, mode: 'insensitive' } } } },
          {
            products: {
              some: {
                isAvailable: true,
                name: { contains: search, mode: 'insensitive' },
              },
            },
          },
        ];
      }

      if (city || neighborhood || deliveryOnly || openOnly) {
        whereClause.settings = {
          is: {
            ...(city ? { city: { contains: city, mode: 'insensitive' } } : {}),
            ...(neighborhood
              ? { neighborhood: { contains: neighborhood, mode: 'insensitive' } }
              : {}),
            ...(deliveryOnly ? { acceptsDelivery: true } : {}),
            ...(openOnly ? { isOpenNow: true } : {}),
          },
        };
      }

      const [distinctSettingsForFacets, restaurants] = await Promise.all([
        prisma.restaurantSettings.findMany({
          where: {
            restaurant: {
              status: { not: 'SUSPENDED' },
              menus: { some: { isPublished: true } },
            },
          },
          select: {
            city: true,
            neighborhood: true,
          },
          distinct: ['city', 'neighborhood'],
          take: 250,
        }),
        prisma.restaurant.findMany({
          where: whereClause,
          orderBy: [{ isSponsoredFeature: 'desc' }, { updatedAt: 'desc' }],
          take: 150,
        select: {
          id: true,
          name: true,
          slug: true,
          description: true,
          logoUrl: true,
          coverUrl: true,
          isSponsoredFeature: true,
          sponsoredUntil: true,
          theme: {
            select: {
              primaryColor: true,
              accentColor: true,
            },
          },
          settings: {
            select: {
              city: true,
              neighborhood: true,
              address: true,
              latitude: true,
              longitude: true,
              googleMapsUrl: true,
              openingHours: true,
              estimatedPrepMinutes: true,
              deliveryFeeKz: true,
              isOpenNow: true,
              acceptsDelivery: true,
              loyaltyEnabled: true,
            },
          },
          products: {
            where: {
              isAvailable: true,
              category: {
                isActive: true,
                menu: { isPublished: true },
              },
            },
            orderBy: [{ isFeatured: 'desc' }, { sortOrder: 'asc' }],
            take: 3,
            select: {
              id: true,
              name: true,
              priceKz: true,
              promoPriceKz: true,
              promoLabel: true,
              imageUrl: true,
            },
          },
          subscriptions: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: {
              plan: true,
              status: true,
            },
          },
          _count: {
            select: {
              products: {
                where: {
                  isAvailable: true,
                  category: {
                    isActive: true,
                    menu: { isPublished: true },
                  },
                },
              },
            },
          },
        },
      }),
    ]);

      const citySet = new Set<string>();
      const neighborhoodSet = new Set<string>();
      for (const item of distinctSettingsForFacets) {
        if (item.city?.trim()) {
          citySet.add(item.city.trim());
        }
        if (item.neighborhood?.trim()) {
          neighborhoodSet.add(item.neighborhood.trim());
        }
      }

      const restaurantIds = restaurants.map((r) => r.id);
      const reviewStatsRows =
        restaurantIds.length > 0
          ? await prisma.review.groupBy({
              by: ['restaurantId'],
              where: { restaurantId: { in: restaurantIds } },
              _avg: { rating: true },
              _count: { id: true },
            })
          : [];
      const reviewStatsByRestaurant = new Map(
        reviewStatsRows.map((row) => [
          row.restaurantId,
          {
            count: row._count.id,
            avg:
              row._avg.rating !== null ? Math.round(row._avg.rating * 10) / 10 : null,
          },
        ]),
      );

      const now = new Date();

      let mapped = restaurants.map((r) => {
        const effectivePlan = resolveEffectivePlan(r.subscriptions[0]);
        const entitlements = getPlanEntitlements(effectivePlan);

        const settings = r.settings
          ? {
              city: r.settings.city,
              neighborhood: r.settings.neighborhood,
              address: r.settings.address,
              latitude: r.settings.latitude,
              longitude: r.settings.longitude,
              googleMapsUrl: r.settings.googleMapsUrl,
              openingHours: r.settings.openingHours,
              estimatedPrepMinutes: r.settings.estimatedPrepMinutes,
              deliveryFeeKz:
                r.settings.deliveryFeeKz !== null ? Number(r.settings.deliveryFeeKz) : null,
              isOpenNow: r.settings.isOpenNow,
              acceptsDelivery: r.settings.acceptsDelivery,
              loyaltyEnabled: entitlements.loyaltyProgram ? r.settings.loyaltyEnabled : false,
            }
          : {
              city: 'Luanda',
              neighborhood: null,
              address: null,
              latitude: null,
              longitude: null,
              googleMapsUrl: null,
              openingHours: null,
              estimatedPrepMinutes: null,
              deliveryFeeKz: null,
              isOpenNow: true,
              acceptsDelivery: true,
              loyaltyEnabled: false,
            };

        const distanceKm =
          hasUserCoords &&
          settings.latitude !== null &&
          settings.longitude !== null
            ? calculateDistanceKm(rawLat, rawLng, settings.latitude, settings.longitude)
            : null;

        const reviewStats = reviewStatsByRestaurant.get(r.id);
        const reviewCount = reviewStats?.count ?? 0;
        const ratingAvg = reviewStats?.avg ?? null;

        const isSponsored = isSponsorActive(r.isSponsoredFeature, r.sponsoredUntil, now);

        return {
          id: r.id,
          name: r.name,
          slug: r.slug,
          description: r.description,
          logoUrl: entitlements.brandImages ? r.logoUrl : null,
          coverUrl: entitlements.brandImages ? r.coverUrl : null,
          distanceKm,
          isSponsored,
          ratingAvg,
          reviewCount,
          theme: entitlements.themeBasicColors && r.theme
            ? r.theme
            : {
                primaryColor: DEFAULT_THEME_VALUES.primaryColor,
                accentColor: DEFAULT_THEME_VALUES.accentColor,
              },
          settings,
          publishedProductCount: r._count.products,
          featuredProducts: r.products.map((p) => ({
            ...p,
            imageUrl: entitlements.productImages ? p.imageUrl : null,
            priceKz: Number(p.priceKz),
            promoPriceKz:
              entitlements.promoPricing && p.promoPriceKz !== null ? Number(p.promoPriceKz) : null,
            promoLabel: entitlements.promoPricing ? p.promoLabel : null,
          })),
        };
      });

      if (hasUserCoords && maxDistanceKm !== null) {
        mapped = mapped.filter(
          (item) => item.distanceKm !== null && item.distanceKm <= maxDistanceKm,
        );
      }

      mapped.sort((a, b) => {
        if (a.isSponsored !== b.isSponsored) {
          return a.isSponsored ? -1 : 1;
        }
        if (sortMode === 'distance' && hasUserCoords) {
          if (a.distanceKm !== null && b.distanceKm !== null) {
            return a.distanceKm - b.distanceKm;
          }
          if (a.distanceKm !== null) return -1;
          if (b.distanceKm !== null) return 1;
        } else if (sortMode === 'fee') {
          const feeA = a.settings.acceptsDelivery
            ? (a.settings.deliveryFeeKz ?? Number.MAX_SAFE_INTEGER)
            : Number.MAX_SAFE_INTEGER;
          const feeB = b.settings.acceptsDelivery
            ? (b.settings.deliveryFeeKz ?? Number.MAX_SAFE_INTEGER)
            : Number.MAX_SAFE_INTEGER;
          if (feeA !== feeB) return feeA - feeB;
        }
        return 0;
      });

      const hasAuthHeader = Boolean(req.headers.authorization);
      res.setHeader('Vary', 'Authorization');
      res.setHeader(
        'Cache-Control',
        hasAuthHeader
          ? 'private, no-store'
          : !hasUserCoords && !search
            ? 'public, max-age=30, stale-while-revalidate=90'
            : 'public, max-age=15, stale-while-revalidate=30',
      );
      const pagedRestaurants = mapped.slice(offset, offset + limit);
      res.status(200).json({
        databaseConfigured: true,
        facets: {
          cities: Array.from(citySet).sort((a, b) => a.localeCompare(b, 'pt')),
          neighborhoods: Array.from(neighborhoodSet).sort((a, b) => a.localeCompare(b, 'pt')),
        },
        restaurants: pagedRestaurants,
        pagination: {
          total: mapped.length,
          limit,
          offset,
          hasMore: offset + pagedRestaurants.length < mapped.length,
        },
      });
    } catch (error: unknown) {
      logServerError('public_menus_directory', error);
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Não foi possível carregar o directório de cardápios neste momento.',
      });
    }
  });

  router.get('/menus/:slug', async (req: Request, res: Response) => {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    if (!slug || !SLUG_REGEX.test(slug)) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'Identificador de cardápio inválido.',
      });
      return;
    }

    const env = parseServerEnv(process.env);
    if (!env.databaseConfigured) {
      res.status(503).json({
        error: 'DATABASE_UNCONFIGURED',
        message: 'Base de dados PostgreSQL por configurar no servidor.',
      });
      return;
    }

    const token = extractBearerToken(req);

    try {
      const prisma = getPrismaClient();
      await Promise.all([
        ensureRestaurantPaymentColumnsOnce(prisma),
        ensureCustomerExperienceSchemaOnce(prisma),
      ]);
      res.setHeader('Vary', 'Authorization');
      const [jwtSecret, restaurant] = await Promise.all([
        token ? resolveJwtSecret(prisma) : Promise.resolve(null),
        prisma.restaurant.findUnique({
          where: { slug },
          select: {
            id: true,
            name: true,
            slug: true,
            description: true,
            logoUrl: true,
            coverUrl: true,
            status: true,
            subscriptions: {
              orderBy: { createdAt: 'desc' },
              take: 1,
              select: {
                id: true,
                plan: true,
                status: true,
                monthlyFeeKz: true,
                startsAt: true,
                expiresAt: true,
              },
            },
            theme: {
              select: {
                id: true,
                restaurantId: true,
                primaryColor: true,
                accentColor: true,
                surfaceColor: true,
                fontPreset: true,
                showCoverImage: true,
                updatedAt: true,
              },
            },
            settings: {
              select: {
                whatsappNumber: true,
                phone: true,
                address: true,
                neighborhood: true,
                city: true,
                latitude: true,
                longitude: true,
                googleMapsUrl: true,
                openingHours: true,
                estimatedPrepMinutes: true,
                deliveryFeeKz: true,
                isOpenNow: true,
                instagramUrl: true,
                facebookUrl: true,
                acceptsDelivery: true,
                currencyCode: true,
                loyaltyEnabled: true,
                loyaltyTargetOrders: true,
                loyaltyRewardText: true,
                paymentBankName: true,
                paymentIban: true,
                paymentAccountHolder: true,
                paymentExpressPhone: true,
              },
            },
            menus: {
              where: { isPublished: true },
              orderBy: { createdAt: 'asc' },
              take: 1,
              select: {
                id: true,
                title: true,
                isPublished: true,
                publishedAt: true,
              },
            },
          },
        }),
      ]);

      let viewerUserId: string | null = null;
      if (token && jwtSecret) {
        res.setHeader('Cache-Control', 'private, no-store');
        const decoded = verifyAccessToken(token, jwtSecret);
        if (decoded) {
          const [isRevoked, activeUser] = await Promise.all([
            isTokenRevokedPersisted(decoded.jti, prisma),
            prisma.user.findUnique({
              where: { id: decoded.sub },
              select: { id: true, isActive: true, sessionsRevokedAt: true },
            }),
          ]);
          const tokenNotRevoked =
            !activeUser?.sessionsRevokedAt ||
            decoded.iat >= Math.floor(activeUser.sessionsRevokedAt.getTime() / 1000);
          if (!isRevoked && activeUser?.isActive && tokenNotRevoked) {
            viewerUserId = activeUser.id;
          }
        }
      } else {
        res.setHeader('Cache-Control', 'public, max-age=15, stale-while-revalidate=60');
      }

      if (!restaurant) {
        res.status(404).json({
          error: 'RESTAURANT_NOT_FOUND',
          message: 'Cardápio não encontrado.',
        });
        return;
      }

      const billingCheck = await resolveLoadedRestaurantBillingAccess(
        prisma,
        restaurant.id,
        restaurant,
      );
      if (!billingCheck.allowed || restaurant.status === 'SUSPENDED') {
        res.status(403).json({
          error: 'RESTAURANT_SUSPENDED',
          message: 'Este estabelecimento encontra-se temporariamente indisponível.',
        });
        return;
      }

      const activeMenu = restaurant.menus[0];
      if (!activeMenu) {
        res.status(404).json({
          error: 'MENU_NOT_PUBLISHED',
          message: 'Este restaurante ainda não publicou o seu cardápio digital.',
        });
        return;
      }

      const [
        categories,
        reviewAggregate,
        recentReviews,
        loyaltyCardRecord,
        favoriteRecord,
        favoriteProductRows,
        viewerProfileRow,
        recentCustomerOrders,
      ] = await Promise.all([
        prisma.category.findMany({
          where: {
            restaurantId: restaurant.id,
            menuId: activeMenu.id,
            isActive: true,
          },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
          select: {
            id: true,
            name: true,
            description: true,
            sortOrder: true,
            products: {
              orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
              select: {
                id: true,
                categoryId: true,
                name: true,
                description: true,
                priceKz: true,
                promoPriceKz: true,
                promoLabel: true,
                optionsJson: true,
                imageUrl: true,
                isAvailable: true,
                isFeatured: true,
                sortOrder: true,
              },
            },
          },
        }),
        prisma.review.aggregate({
          where: { restaurantId: restaurant.id },
          _avg: { rating: true },
          _count: { id: true },
        }),
        prisma.review.findMany({
          where: { restaurantId: restaurant.id },
          orderBy: { createdAt: 'desc' },
          take: 5,
          select: {
            id: true,
            rating: true,
            tag: true,
            comment: true,
            createdAt: true,
            user: { select: { name: true } },
          },
        }),
        viewerUserId
          ? prisma.loyaltyCard.findUnique({
              where: {
                userId_restaurantId: {
                  userId: viewerUserId,
                  restaurantId: restaurant.id,
                },
              },
              select: {
                id: true,
                stampsCount: true,
                redeemedCount: true,
              },
            })
          : Promise.resolve(null),
        viewerUserId
          ? prisma.favoriteRestaurant.findUnique({
              where: {
                userId_restaurantId: {
                  userId: viewerUserId,
                  restaurantId: restaurant.id,
                },
              },
              select: { id: true },
            })
          : Promise.resolve(null),
        viewerUserId
          ? prisma.favoriteProduct.findMany({
              where: {
                userId: viewerUserId,
                restaurantId: restaurant.id,
              },
              select: { productId: true },
            })
          : Promise.resolve([]),
        viewerUserId
          ? prisma.user.findUnique({
              where: { id: viewerUserId },
              select: {
                defaultFulfillment: true,
                defaultPaymentMethod: true,
                defaultOrderNotes: true,
                savedAddresses: {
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
                },
              },
            })
          : Promise.resolve(null),
        viewerUserId
          ? prisma.order.findMany({
              where: {
                customerUserId: viewerUserId,
                restaurantId: restaurant.id,
              },
              orderBy: { createdAt: 'desc' },
              take: 8,
              select: {
                id: true,
                orderNumber: true,
                fulfillmentType: true,
                tableLabel: true,
                status: true,
                totalKz: true,
                createdAt: true,
                items: {
                  select: {
                    productId: true,
                    productName: true,
                    quantity: true,
                    subtotalKz: true,
                    selectedOptionsSummary: true,
                    selectedOptionIds: true,
                  },
                },
              },
            })
          : Promise.resolve([]),
      ]);

      const entitlements = billingCheck.entitlements;

      const serializedSettings = restaurant.settings
        ? {
            ...restaurant.settings,
            loyaltyEnabled: entitlements.loyaltyProgram
              ? restaurant.settings.loyaltyEnabled
              : false,
            deliveryFeeKz:
              restaurant.settings.deliveryFeeKz !== null
                ? Number(restaurant.settings.deliveryFeeKz)
                : null,
            paymentBankName: entitlements.paymentCoordinates
              ? restaurant.settings.paymentBankName
              : null,
            paymentIban: entitlements.paymentCoordinates
              ? restaurant.settings.paymentIban
              : null,
            paymentAccountHolder: entitlements.paymentCoordinates
              ? restaurant.settings.paymentAccountHolder
              : null,
            paymentExpressPhone: entitlements.paymentCoordinates
              ? restaurant.settings.paymentExpressPhone
              : null,
          }
        : {
            whatsappNumber: null,
            phone: null,
            address: null,
            neighborhood: null,
            city: 'Luanda',
            latitude: null,
            longitude: null,
            googleMapsUrl: null,
            openingHours: null,
            estimatedPrepMinutes: null,
            deliveryFeeKz: null,
            isOpenNow: true,
            instagramUrl: null,
            facebookUrl: null,
            acceptsDelivery: true,
            currencyCode: 'AOA',
            loyaltyEnabled: false,
            loyaltyTargetOrders: 8,
            loyaltyRewardText: null,
            paymentBankName: null,
            paymentIban: null,
            paymentAccountHolder: null,
            paymentExpressPhone: null,
          };

      const loyaltyProgress =
        entitlements.loyaltyProgram && serializedSettings.loyaltyEnabled
          ? evaluateLoyaltyProgress({
              enabled: true,
              stampsCount: loyaltyCardRecord?.stampsCount ?? 0,
              targetOrders: serializedSettings.loyaltyTargetOrders,
              rewardText: serializedSettings.loyaltyRewardText,
            })
          : null;

      const rawTheme = restaurant.theme ?? {
        primaryColor: DEFAULT_THEME_VALUES.primaryColor,
        accentColor: DEFAULT_THEME_VALUES.accentColor,
        surfaceColor: DEFAULT_THEME_VALUES.surfaceColor,
        fontPreset: DEFAULT_THEME_VALUES.fontPreset,
        showCoverImage: DEFAULT_THEME_VALUES.showCoverImage,
      };

      const effectiveTheme = {
        ...rawTheme,
        primaryColor: entitlements.themeBasicColors
          ? rawTheme.primaryColor
          : DEFAULT_THEME_VALUES.primaryColor,
        accentColor: entitlements.themeBasicColors
          ? rawTheme.accentColor
          : DEFAULT_THEME_VALUES.accentColor,
        surfaceColor: entitlements.themeAdvanced
          ? rawTheme.surfaceColor
          : DEFAULT_THEME_VALUES.surfaceColor,
        fontPreset: entitlements.themeAdvanced
          ? rawTheme.fontPreset
          : DEFAULT_THEME_VALUES.fontPreset,
        showCoverImage: entitlements.themeAdvanced
          ? rawTheme.showCoverImage
          : entitlements.brandImages,
      };

      const availableProductIds = new Set<string>();
      for (const cat of categories) {
        for (const prod of cat.products) {
          if (prod.isAvailable) {
            availableProductIds.add(prod.id);
          }
        }
      }

      const normalizedViewerOrders = recentCustomerOrders.map((order) => ({
        id: order.id,
        orderNumber: order.orderNumber,
        fulfillmentType: order.fulfillmentType as FulfillmentType,
        tableLabel: order.tableLabel,
        status: order.status as OrderStatusValue,
        totalKz: Number(order.totalKz),
        createdAt: order.createdAt.toISOString(),
        items: order.items.map((item) => ({
          productId: item.productId,
          productName: item.productName,
          quantity: item.quantity,
          subtotalKz: Number(item.subtotalKz),
          selectedOptionsSummary: item.selectedOptionsSummary,
          selectedOptionIds: entitlements.productOptions
            ? parseStoredOptionIds(item.selectedOptionIds)
            : [],
        })),
      }));

      const lastNonCancelledOrder =
        normalizedViewerOrders.find((o) => o.status !== 'CANCELLED') ?? null;
      const openTableTab = computeOpenTableTabSummary(normalizedViewerOrders);
      const habitualProductIds = extractHabitualProductIds(
        normalizedViewerOrders,
        availableProductIds,
        4,
      );

      const defaultFulfillment: FulfillmentType =
        viewerProfileRow?.defaultFulfillment === 'MESA' ||
        viewerProfileRow?.defaultFulfillment === 'RETIRADA'
          ? viewerProfileRow.defaultFulfillment
          : 'ENTREGA';

      res.status(200).json({
        restaurant: {
          id: restaurant.id,
          name: restaurant.name,
          slug: restaurant.slug,
          description: restaurant.description,
          logoUrl: entitlements.brandImages ? restaurant.logoUrl : null,
          coverUrl: entitlements.brandImages ? restaurant.coverUrl : null,
        },
        menu: activeMenu,
        planCapabilities: {
          plan: billingCheck.effectivePlan,
          canOrderOnline: entitlements.whatsappCartOrders,
          canUseTableCalls: entitlements.tableCalls,
          canUseLoyalty: entitlements.loyaltyProgram,
          canShowPaymentCoordinates: entitlements.paymentCoordinates,
        },
        theme: effectiveTheme,
        settings: serializedSettings,
        loyalty: loyaltyProgress
          ? {
              ...loyaltyProgress,
              redeemedCount: loyaltyCardRecord?.redeemedCount ?? 0,
            }
          : null,
        isFavorite: Boolean(favoriteRecord),
        favoriteProductIds: favoriteProductRows.map((fp) => fp.productId),
        customerProfile: viewerProfileRow
          ? {
              defaultFulfillment,
              defaultPaymentMethod: viewerProfileRow.defaultPaymentMethod,
              defaultOrderNotes: viewerProfileRow.defaultOrderNotes,
              savedAddresses: viewerProfileRow.savedAddresses.map((addr) => ({
                ...addr,
                createdAt: addr.createdAt.toISOString(),
                updatedAt: addr.updatedAt.toISOString(),
              })),
            }
          : null,
        customerHistory: viewerUserId
          ? {
              lastOrder: lastNonCancelledOrder
                ? {
                    id: lastNonCancelledOrder.id,
                    orderNumber: lastNonCancelledOrder.orderNumber,
                    totalKz: lastNonCancelledOrder.totalKz,
                    status: lastNonCancelledOrder.status,
                    createdAt: lastNonCancelledOrder.createdAt,
                    items: lastNonCancelledOrder.items.map((item) => ({
                      productId: item.productId,
                      productName: item.productName,
                      quantity: item.quantity,
                      selectedOptionsSummary: item.selectedOptionsSummary,
                      selectedOptionIds: item.selectedOptionIds,
                    })),
                  }
                : null,
              habitualProductIds,
              openTableTab: openTableTab
                ? {
                    tableLabel: openTableTab.tableLabel,
                    ordersCount: openTableTab.ordersCount,
                    itemsCount: openTableTab.itemsCount,
                    totalKz: openTableTab.totalKz,
                    orders: openTableTab.orders.map((ord) => ({
                      id: ord.id,
                      orderNumber: ord.orderNumber,
                      totalKz: ord.totalKz,
                      status: ord.status as OrderStatusValue,
                      createdAt:
                        typeof ord.createdAt === 'string'
                          ? ord.createdAt
                          : ord.createdAt.toISOString(),
                      items: ord.items.map((it) => ({
                        productName: it.productName,
                        quantity: it.quantity,
                        subtotalKz: it.subtotalKz,
                      })),
                    })),
                  }
                : null,
            }
          : null,
        reviewsSummary: {
          average:
            reviewAggregate._avg.rating !== null
              ? Math.round(reviewAggregate._avg.rating * 10) / 10
              : null,
          count: reviewAggregate._count.id,
          recent: recentReviews.map((rev) => ({
            id: rev.id,
            rating: rev.rating,
            tag: rev.tag,
            comment: rev.comment,
            authorName: rev.user.name.split(' ')[0] || 'Cliente',
            createdAt: rev.createdAt.toISOString(),
          })),
        },
        categories: categories.map((cat) => ({
          ...cat,
          products: cat.products.map((prod) => ({
            ...prod,
            imageUrl: entitlements.productImages ? prod.imageUrl : null,
            priceKz: Number(prod.priceKz),
            promoPriceKz:
              entitlements.promoPricing && prod.promoPriceKz !== null
                ? Number(prod.promoPriceKz)
                : null,
            promoLabel: entitlements.promoPricing ? prod.promoLabel : null,
            optionsJson: entitlements.productOptions
              ? parseProductOptionGroups(prod.optionsJson)
              : [],
          })),
        })),
      });
    } catch (error: unknown) {
      logServerError('public_menu_detail', error, { slug });
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Não foi possível carregar o cardápio neste momento.',
      });
    }
  });

  router.post(
    '/table-calls/:slug',
    publicTableCallLimiter,
    requirePublicSlugPlanAccess({
      requiredFeature: 'tableCalls',
      unavailableMessage: 'Este cardápio não está disponível.',
    }),
    async (req: PublicSlugRequest, res: Response) => {
      const parsed = createTableCallSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Dados do pedido de mesa inválidos.',
        });
        return;
      }

      const restaurant = req.publicRestaurantAccess!.restaurant;
      const restaurantSlug = String(req.params.slug || '').trim().toLowerCase();
      const token = extractBearerToken(req);

      try {
        const prisma = getPrismaClient();
        let customerUserId: string | null = null;
        if (token) {
          try {
            const jwtSecret = await resolveJwtSecret(prisma);
            const decoded = verifyAccessToken(token, jwtSecret);
            if (decoded) {
              const [isRevoked, activeUser] = await Promise.all([
                isTokenRevokedPersisted(decoded.jti, prisma),
                prisma.user.findUnique({
                  where: { id: decoded.sub },
                  select: { id: true, isActive: true, sessionsRevokedAt: true },
                }),
              ]);
              const tokenNotRevoked =
                !activeUser?.sessionsRevokedAt ||
                decoded.iat >= Math.floor(activeUser.sessionsRevokedAt.getTime() / 1000);
              if (!isRevoked && activeUser?.isActive && tokenNotRevoked) {
                customerUserId = activeUser.id;
              }
            }
          } catch {
            // Keep anonymous table call working if token lookup fails
          }
        }

        const call = await prisma.tableCall.create({
          data: {
            restaurantId: restaurant.id,
            customerUserId,
            tableLabel: parsed.data.tableLabel,
            callType: parsed.data.callType,
            notes: parsed.data.notes ? parsed.data.notes : null,
          },
          select: {
            id: true,
            tableLabel: true,
            callType: true,
            status: true,
            notes: true,
            createdAt: true,
          },
        });

        const copy = buildTableCallNotificationCopy({
          restaurantName: restaurant.name,
          tableLabel: call.tableLabel,
          callType: call.callType,
          notes: call.notes,
        });
        await notifyRestaurantMembers({
          prisma,
          restaurantId: restaurant.id,
          restaurantName: restaurant.name,
          restaurantSlug,
          requireOrderPermission: true,
          category: 'TABLE_CALL',
          title: copy.title,
          message: copy.message,
          actionPath: '/painel?secao=orders',
          referenceId: call.id,
        });

        res.status(201).json({ tableCall: call });
      } catch (error: unknown) {
        logServerError('public_table_call_create', error, { requestId: res.locals.requestId });
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Não foi possível enviar a chamada de mesa.',
        });
      }
    },
  );

  router.get('/table-calls/:slug/:callId', async (req: Request, res: Response) => {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const idCheck = uuidParamSchema.safeParse(req.params.callId);
    if (!slug || !SLUG_REGEX.test(slug) || !idCheck.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Identificador inválido.' });
      return;
    }

    res.setHeader('Cache-Control', 'no-store, private');

    try {
      const prisma = getPrismaClient();
      const call = await prisma.tableCall.findFirst({
        where: {
          id: idCheck.data,
          restaurant: { slug },
        },
        select: {
          id: true,
          tableLabel: true,
          callType: true,
          status: true,
          notes: true,
          createdAt: true,
          resolvedAt: true,
        },
      });

      if (!call) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Chamada de mesa não encontrada.' });
        return;
      }

      res.status(200).json({ tableCall: call });
    } catch (error: unknown) {
      logServerError('public_table_call_get', error, { requestId: res.locals.requestId });
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao consultar estado da chamada.',
      });
    }
  });

  router.get('/table-calls/:slug/:callId/stream', async (req: Request, res: Response) => {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const idCheck = uuidParamSchema.safeParse(req.params.callId);
    if (!slug || !SLUG_REGEX.test(slug) || !idCheck.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Identificador inválido.' });
      return;
    }

    try {
      const prisma = getPrismaClient();
      const existing = await prisma.tableCall.findFirst({
        where: {
          id: idCheck.data,
          restaurant: { slug },
        },
        select: {
          id: true,
          restaurantId: true,
          tableLabel: true,
          callType: true,
          status: true,
          resolvedAt: true,
        },
      });

      if (!existing) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Chamada de mesa não encontrada.' });
        return;
      }

      openBoundedSseStream(req, res, {
        initialEvent: {
          name: 'table_call_status',
          data: {
            id: existing.id,
            restaurantId: existing.restaurantId,
            tableLabel: existing.tableLabel,
            callType: existing.callType,
            status: existing.status,
            resolvedAt: existing.resolvedAt ? existing.resolvedAt.toISOString() : null,
          },
        },
        subscribe: (writeEvent) =>
          subscribeTableCallStatus(existing.id, (payload) => {
            writeEvent('table_call_status', payload);
          }),
      });
    } catch (error: unknown) {
      logServerError('public_table_call_stream', error);
      if (!res.headersSent) {
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao acompanhar chamada de mesa.',
        });
      }
    }
  });

  router.post(
    '/orders/:slug',
    publicOrderLimiter,
    requirePublicSlugPlanAccess({
      requiredFeature: 'whatsappCartOrders',
      unavailableMessage: 'Este cardápio não está disponível para receber pedidos.',
      suspendedMessage: 'Este estabelecimento encontra-se temporariamente suspenso para receber pedidos.',
      deps: {
        getPrisma,
        isDatabaseConfigured: deps.isDatabaseConfigured,
      },
    }),
    async (req: PublicSlugRequest, res: Response) => {
      const parsed = createPublicOrderSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Dados do pedido inválidos.',
        });
        return;
      }

      const data = parsed.data;
      const token = extractBearerToken(req);
      const restaurant = req.publicRestaurantAccess!.restaurant;

      try {
        const prisma = getPrisma();
        await ensureCustomerExperienceSchemaOnce(prisma);

        let authenticatedUser: { id: string; phone: string | null } | null = null;
        if (token) {
          const jwtSecret = await resolveJwtSecret(prisma);
          const decoded = verifyAccessToken(token, jwtSecret);
          if (!decoded) {
            res.status(401).json({
              error: 'INVALID_TOKEN',
              message: 'A sua sessão expirou. Inicie sessão novamente ou peça sem conta.',
            });
            return;
          }
          const [isRevoked, userRecord] = await Promise.all([
            isTokenRevokedPersisted(decoded.jti, prisma),
            prisma.user.findUnique({
              where: { id: decoded.sub },
              select: { id: true, phone: true, isActive: true, sessionsRevokedAt: true },
            }),
          ]);
          if (isRevoked) {
            res.status(401).json({
              error: 'INVALID_TOKEN',
              message: 'A sua sessão expirou. Inicie sessão novamente ou peça sem conta.',
            });
            return;
          }
          if (!userRecord || !userRecord.isActive) {
            res.status(401).json({
              error: 'ACCOUNT_DISABLED',
              message: 'Conta inexistente ou desactivada.',
            });
            return;
          }
          if (
            userRecord.sessionsRevokedAt &&
            decoded.iat < Math.floor(userRecord.sessionsRevokedAt.getTime() / 1000)
          ) {
            res.status(401).json({
              error: 'INVALID_TOKEN',
              message: 'A sua sessão expirou. Inicie sessão novamente ou peça sem conta.',
            });
            return;
          }
          authenticatedUser = { id: userRecord.id, phone: userRecord.phone };
        }

      if (restaurant.settings && restaurant.settings.isOpenNow === false) {
        res.status(409).json({
          error: 'RESTAURANT_PAUSED',
          message: 'Este estabelecimento encontra-se temporariamente fechado ou em pausa de pedidos.',
        });
        return;
      }

      if (data.fulfillmentType === 'ENTREGA' && restaurant.settings?.acceptsDelivery === false) {
        res.status(400).json({
          error: 'DELIVERY_UNAVAILABLE',
          message:
            'Este estabelecimento não aceita entregas ao domicílio. Seleccione Levantamento ou Consumo na Mesa.',
        });
        return;
      }

      const uniqueProductIds = Array.from(new Set(data.items.map((item) => item.productId)));
      const dbProducts = await prisma.product.findMany({
        where: {
          id: { in: uniqueProductIds },
          restaurantId: restaurant.id,
          isAvailable: true,
          category: {
            isActive: true,
            menu: { isPublished: true },
          },
        },
        select: {
          id: true,
          name: true,
          priceKz: true,
          promoPriceKz: true,
          optionsJson: true,
        },
      });

      const productMap = new Map<string, AuthoritativeProductInfo>(
        dbProducts.map((p) => [
          p.id,
          {
            id: p.id,
            name: p.name,
            priceKz: Number(p.priceKz),
            promoPriceKz: p.promoPriceKz !== null ? Number(p.promoPriceKz) : null,
            optionsJson: p.optionsJson,
          },
        ]),
      );

      let summary;
      try {
        summary = computeOrderSummary(data.items, productMap);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.startsWith('MISSING_REQUIRED_OPTION:')) {
          const groupName = msg.split(':')[1] || 'obrigatória';
          res.status(400).json({
            error: 'VALIDATION_ERROR',
            message: `Seleccione uma opção obrigatória em "${groupName}".`,
          });
          return;
        }
        if (msg.startsWith('TOO_MANY_OPTIONS:') || msg.startsWith('INVALID_PRODUCT_OPTIONS:')) {
          res.status(400).json({
            error: 'VALIDATION_ERROR',
            message: 'As variações seleccionadas para um dos pratos são inválidas.',
          });
          return;
        }
        res.status(400).json({
          error: 'ITEM_UNAVAILABLE',
          message:
            'Um ou mais produtos seleccionados já não estão disponíveis. Actualize o cardápio.',
        });
        return;
      }

      const deliveryFeeKz =
        data.fulfillmentType === 'ENTREGA' && restaurant.settings?.deliveryFeeKz != null
          ? Math.max(0, Number(restaurant.settings.deliveryFeeKz))
          : 0;
      const grandTotalKz = Math.round((summary.totalKz + deliveryFeeKz) * 100) / 100;

      const customerLocationUrl = data.customerLocation
        ? buildCustomerPinMapsUrl(data.customerLocation.latitude, data.customerLocation.longitude)
        : null;

      const resolvedTableLabel =
        data.fulfillmentType === 'MESA'
          ? data.tableLabel?.trim() || data.deliveryAddress?.trim() || null
          : null;

      const addressWithPin =
        data.deliveryAddress?.trim() && customerLocationUrl
          ? `${data.deliveryAddress.trim()} (${customerLocationUrl})`
          : data.deliveryAddress?.trim() || customerLocationUrl || null;

      const dateTag = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
      const orderNumber = `FM-${dateTag}-${suffix}`;
      const hasWhatsapp = Boolean(normalizeWhatsappNumber(restaurant.settings?.whatsappNumber));
      const resolvedPhone = data.customerPhone?.trim() || authenticatedUser?.phone || null;

      const wantsLoyaltyRedemption = Boolean(data.redeemLoyaltyReward);
      if (wantsLoyaltyRedemption && !authenticatedUser) {
        res.status(401).json({
          error: 'LOYALTY_AUTH_REQUIRED',
          message: 'Inicie sessão na sua conta para activar o prémio de fidelidade.',
        });
        return;
      }

      const loyaltySettings = wantsLoyaltyRedemption
        ? await prisma.restaurantSettings.findUnique({
            where: { restaurantId: restaurant.id },
            select: {
              loyaltyEnabled: true,
              loyaltyTargetOrders: true,
              loyaltyRewardText: true,
            },
          })
        : null;

      const loyaltyEnabledForRestaurant = Boolean(
        req.publicRestaurantAccess!.billing.entitlements.loyaltyProgram &&
          loyaltySettings?.loyaltyEnabled,
      );
      if (wantsLoyaltyRedemption && !loyaltyEnabledForRestaurant) {
        res.status(400).json({
          error: 'LOYALTY_UNAVAILABLE',
          message: 'Este restaurante não tem programa de fidelidade activo neste momento.',
        });
        return;
      }

      const loyaltyTargetOrders = Math.max(2, loyaltySettings?.loyaltyTargetOrders ?? 8);
      const loyaltyRewardText =
        loyaltySettings?.loyaltyRewardText?.trim() || 'Prato ou bebida de oferta';

      const rawIdempotencyHeader = req.headers['x-idempotency-key'];
      const idempotencyKey =
        typeof rawIdempotencyHeader === 'string' &&
        IDEMPOTENCY_KEY_REGEX.test(rawIdempotencyHeader.trim())
          ? rawIdempotencyHeader.trim()
          : null;

      const orderFingerprint = buildPublicOrderFingerprint({
        restaurantId: restaurant.id,
        customerUserId: authenticatedUser?.id ?? null,
        customerName: data.customerName,
        customerPhone: resolvedPhone,
        fulfillmentType: data.fulfillmentType,
        tableLabel: resolvedTableLabel,
        deliveryAddress: addressWithPin,
        notes: data.notes ? data.notes : null,
        grandTotalKz,
        redeemLoyaltyReward: wantsLoyaltyRedemption,
        lines: summary.lines,
      });

      const cacheKey = idempotencyKey ? `${restaurant.id}:${idempotencyKey}` : null;
      const nowMs = Date.now();
      prunePublicOrderIdempotencyCache(nowMs);
      const cachedEntry = cacheKey ? publicOrderIdempotencyCache.get(cacheKey) : undefined;
      if (cachedEntry && cachedEntry.expiresAt > nowMs && cachedEntry.fingerprint !== orderFingerprint) {
        res.status(409).json({
          error: 'IDEMPOTENCY_KEY_REUSE',
          message:
            'Esta chave de envio já foi usada para outro pedido. Actualize o carrinho e tente novamente.',
        });
        return;
      }
      const cachedOrderId =
        cachedEntry && cachedEntry.expiresAt > nowMs && cachedEntry.fingerprint === orderFingerprint
          ? cachedEntry.orderId
          : null;

      const orderSelect = {
        id: true,
        customerUserId: true,
        orderNumber: true,
        customerName: true,
        customerPhone: true,
        fulfillmentType: true,
        tableLabel: true,
        deliveryFeeKz: true,
        deliveryAddress: true,
        notes: true,
        totalKz: true,
        status: true,
        sentViaWhatsapp: true,
        loyaltyRewardRedeemed: true,
        createdAt: true,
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
      } as const;

      const txOutcome = await prisma.$transaction(async (tx) => {
        if (typeof (tx as { $executeRaw?: unknown }).$executeRaw === 'function') {
          const lockToken = idempotencyKey
            ? `pubord:${restaurant.id}:${idempotencyKey}`
            : `pubord:${restaurant.id}:${orderFingerprint}`;
          await (
            tx as {
              $executeRaw: (strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;
            }
          ).$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockToken}))`;
        }

        const latestSettings = await tx.restaurantSettings.findUnique({
          where: { restaurantId: restaurant.id },
          select: { isOpenNow: true },
        });
        if (latestSettings && latestSettings.isOpenNow === false) {
          throw new Error('RESTAURANT_PAUSED');
        }

        if (cachedOrderId) {
          const existingByKey = await tx.order.findFirst({
            where: {
              id: cachedOrderId,
              restaurantId: restaurant.id,
            },
            select: orderSelect,
          });
          if (existingByKey) {
            return { order: existingByKey, customerNotification: null, deduplicated: true };
          }
        }

        const recentCandidates = await tx.order.findMany({
          where: {
            restaurantId: restaurant.id,
            customerUserId: authenticatedUser?.id ?? null,
            customerName: data.customerName,
            customerPhone: resolvedPhone,
            fulfillmentType: data.fulfillmentType,
            tableLabel: resolvedTableLabel,
            deliveryAddress: addressWithPin,
            notes: data.notes ? data.notes : null,
            totalKz: grandTotalKz.toFixed(2),
            loyaltyRewardRedeemed: wantsLoyaltyRedemption,
            status: 'PENDING',
            createdAt: { gte: new Date(Date.now() - ORDER_DEDUPE_WINDOW_MS) },
          },
          orderBy: { createdAt: 'desc' },
          take: 3,
          select: orderSelect,
        });

        const recentDuplicate = recentCandidates.find((candidate) =>
          doesOrderMatchLines(candidate.items, summary.lines),
        );
        if (recentDuplicate) {
          return { order: recentDuplicate, customerNotification: null, deduplicated: true };
        }

        if (authenticatedUser && !authenticatedUser.phone && resolvedPhone) {
          await tx.user.update({
            where: { id: authenticatedUser.id },
            data: { phone: resolvedPhone },
          });
        }

        let loyaltyRewardRedeemed = false;
        if (wantsLoyaltyRedemption && authenticatedUser) {
          const redeemedCard = await tx.loyaltyCard.updateMany({
            where: {
              userId: authenticatedUser.id,
              restaurantId: restaurant.id,
              stampsCount: { gte: loyaltyTargetOrders },
            },
            data: {
              stampsCount: { decrement: loyaltyTargetOrders },
              redeemedCount: { increment: 1 },
            },
          });

          if (redeemedCard.count === 0) {
            throw new Error('LOYALTY_NOT_READY');
          }
          loyaltyRewardRedeemed = true;
        }

        const order = await tx.order.create({
          data: {
            restaurantId: restaurant.id,
            customerUserId: authenticatedUser?.id ?? null,
            orderNumber,
            customerName: data.customerName,
            customerPhone: resolvedPhone,
            fulfillmentType: data.fulfillmentType,
            tableLabel: resolvedTableLabel,
            deliveryFeeKz: deliveryFeeKz.toFixed(2),
            deliveryAddress: addressWithPin,
            notes: data.notes ? data.notes : null,
            totalKz: grandTotalKz.toFixed(2),
            status: 'PENDING',
            sentViaWhatsapp: hasWhatsapp,
            loyaltyRewardRedeemed,
            items: {
              create: summary.lines.map((line) => ({
                productId: line.productId,
                productName: line.productName,
                selectedOptionsSummary: line.selectedOptionsSummary,
                selectedOptionIds:
                  line.selectedOptionIds.length > 0 ? line.selectedOptionIds : undefined,
                unitPriceKz: line.unitPriceKz.toFixed(2),
                quantity: line.quantity,
                subtotalKz: line.subtotalKz.toFixed(2),
              })),
            },
          },
          select: orderSelect,
        });

        let customerNotification = null;
        if (authenticatedUser) {
          const copy = buildOrderStatusNotificationCopy(orderNumber, restaurant.name, 'PENDING');
          customerNotification = await tx.orderNotification.create({
            data: {
              userId: authenticatedUser.id,
              orderId: order.id,
              restaurantId: restaurant.id,
              status: 'PENDING',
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
        }

        return { order, customerNotification, deduplicated: false };
      }, { maxWait: 5000, timeout: 10000 });

      const createdOrder = txOutcome.order;
      if (cacheKey) {
        publicOrderIdempotencyCache.set(cacheKey, {
          orderId: createdOrder.id,
          fingerprint: orderFingerprint,
          expiresAt: Date.now() + ORDER_IDEMPOTENCY_TTL_MS,
        });
      }

      const restaurantSlug = String(req.params.slug || '').trim().toLowerCase();

      if (!txOutcome.deduplicated) {
        if (txOutcome.customerNotification) {
          emitOrderAlert({
            id: txOutcome.customerNotification.id,
            userId: txOutcome.customerNotification.userId,
            orderId: txOutcome.customerNotification.orderId,
            restaurantId: txOutcome.customerNotification.restaurantId,
            restaurantName: restaurant.name,
            restaurantSlug,
            orderNumber: createdOrder.orderNumber,
            status: 'PENDING',
            title: txOutcome.customerNotification.title,
            message: txOutcome.customerNotification.message,
            isRead: false,
            createdAt: txOutcome.customerNotification.createdAt.toISOString(),
          });
        }

        const restaurantOrderCopy = buildNewOrderRestaurantNotificationCopy({
          restaurantName: restaurant.name,
          orderNumber: createdOrder.orderNumber,
          customerName: createdOrder.customerName,
          fulfillmentType: data.fulfillmentType,
          tableLabel: resolvedTableLabel,
          totalKz: grandTotalKz,
        });
        await notifyRestaurantMembers({
          prisma,
          restaurantId: restaurant.id,
          restaurantName: restaurant.name,
          restaurantSlug,
          requireOrderPermission: true,
          category: 'NEW_ORDER',
          title: restaurantOrderCopy.title,
          message: restaurantOrderCopy.message,
          actionPath: '/painel?secao=orders',
          referenceId: createdOrder.id,
        });

        if (createdOrder.loyaltyRewardRedeemed && authenticatedUser) {
          const loyaltyOrderCopy = buildLoyaltyRedeemedOnOrderCopy({
            restaurantName: restaurant.name,
            orderNumber: createdOrder.orderNumber,
            customerName: createdOrder.customerName,
            rewardText: loyaltyRewardText,
          });
          await Promise.all([
            dispatchSystemNotifications({
              prisma,
              userIds: [authenticatedUser.id],
              restaurantId: restaurant.id,
              restaurantName: restaurant.name,
              restaurantSlug,
              category: 'LOYALTY_REWARD',
              audience: 'CUSTOMER',
              title: loyaltyOrderCopy.title,
              message: loyaltyOrderCopy.message,
              actionPath: '/meus-pedidos',
              referenceId: createdOrder.id,
            }),
            notifyRestaurantMembers({
              prisma,
              restaurantId: restaurant.id,
              restaurantName: restaurant.name,
              restaurantSlug,
              requireOrderPermission: true,
              category: 'LOYALTY_REWARD',
              title: loyaltyOrderCopy.title,
              message: loyaltyOrderCopy.message,
              actionPath: '/painel?secao=orders',
              referenceId: createdOrder.id,
            }),
          ]);
        }
      }

      const whatsappMessage = formatWhatsappOrderMessage({
        restaurantName: restaurant.name,
        orderNumber: createdOrder.orderNumber,
        customerName: createdOrder.customerName,
        customerPhone: createdOrder.customerPhone,
        fulfillmentType: data.fulfillmentType,
        tableLabel: resolvedTableLabel,
        deliveryAddress: data.deliveryAddress?.trim() || null,
        customerLocationUrl,
        deliveryFeeKz,
        notes: createdOrder.notes,
        loyaltyRewardText: createdOrder.loyaltyRewardRedeemed ? loyaltyRewardText : null,
        items: summary.lines,
        totalKz: grandTotalKz,
      });

      const whatsappUrl = buildWhatsappClickToChatUrl(
        restaurant.settings?.whatsappNumber,
        whatsappMessage,
      );

      const { customerUserId, ...orderRest } = createdOrder;

      res.status(txOutcome.deduplicated ? 200 : 201).json({
        order: {
          ...orderRest,
          hasCustomerAccount: Boolean(customerUserId),
          deliveryFeeKz: Number(createdOrder.deliveryFeeKz),
          totalKz: Number(createdOrder.totalKz),
          items: createdOrder.items.map((item) => ({
            ...item,
            selectedOptionIds: parseStoredOptionIds(item.selectedOptionIds),
            unitPriceKz: Number(item.unitPriceKz),
            subtotalKz: Number(item.subtotalKz),
          })),
        },
        whatsappMessage,
        whatsappUrl,
        ...(txOutcome.deduplicated ? { deduplicated: true } : {}),
      });
    } catch (err: unknown) {
      if (err instanceof Error && err.message === 'RESTAURANT_PAUSED') {
        res.status(409).json({
          error: 'RESTAURANT_PAUSED',
          message: 'Este estabelecimento encontra-se temporariamente fechado ou em pausa de pedidos.',
        });
        return;
      }
      if (err instanceof Error && err.message === 'LOYALTY_NOT_READY') {
        res.status(400).json({
          error: 'LOYALTY_NOT_READY',
          message: 'Ainda não tem carimbos suficientes para activar o prémio neste pedido.',
        });
        return;
      }
      logServerError('public_order_create', err, { requestId: res.locals.requestId });
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Não foi possível registar o seu pedido. Tente novamente.',
      });
    }
  });

  router.post(
    '/diagnostic-leads',
    diagnosticLeadLimiter,
    async (req: Request, res: Response) => {
      const env = parseServerEnv(process.env);
      if (!env.databaseConfigured) {
        res.status(503).json({
          error: 'DATABASE_UNCONFIGURED',
          message: 'Base de dados PostgreSQL por configurar no servidor.',
        });
        return;
      }

      const parsed = diagnosticLeadSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Dados do diagnóstico inválidos.',
        });
        return;
      }

      const data = parsed.data;
      const hasContactInfo = Boolean(data.contactPhone?.trim() || data.contactName?.trim());

      try {
        const prisma = getPrismaClient();
        await ensureAuthSchemaOnce(prisma);
        const created = await prisma.commercialDiagnosticLead.create({
          data: {
            businessType: data.businessType,
            orderChannel: data.orderChannel,
            dailyOrdersBucket: data.dailyOrdersBucket,
            hasDigitalMenu: data.hasDigitalMenu,
            painPointsJson: data.painPoints,
            recommendedPlan: data.recommendedPlan,
            contactName: data.contactName?.trim() || null,
            contactPhone: data.contactPhone?.trim() || null,
            restaurantName: data.restaurantName?.trim() || null,
            city: data.city?.trim() || null,
            sourcePage: data.sourcePage?.trim() || '/',
            status: hasContactInfo ? 'CONTACT_REQUESTED' : 'NEW',
          },
          select: { id: true },
        });

        res.status(201).json({ leadId: created.id });
      } catch (error: unknown) {
        logServerError('public_diagnostic_lead_create', error);
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Não foi possível registar os dados do diagnóstico neste momento.',
        });
      }
    },
  );

  return router;
}
