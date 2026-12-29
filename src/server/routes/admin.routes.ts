import { Router } from 'express';
import type { RequestHandler, Response } from 'express';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import { resolveJwtSecret } from '../config/env.ts';
import { getPrismaClient } from '../db/prisma.ts';
import { requireAuth, requireSuperAdmin } from '../middleware/auth.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import { logServerError } from '../security/logger.ts';
import {
  aggregateAdminOverviewMetrics,
  buildSubscriptionPaymentTotalsMap,
} from '../services/adminMetrics.ts';
import { recordAuditLog } from '../services/auditLog.ts';
import { notifyRestaurantMembers } from '../services/notifications.ts';
import {
  approvePasswordRecovery,
  listPasswordRecoveries,
  parseRecoveryStatusFilter,
  rejectPasswordRecovery,
} from '../services/passwordRecoveryService.ts';
import { syncExpiredSubscriptions } from '../services/subscriptionEnforcement.ts';
import {
  getBillingCycleSpec,
  getCommercialPlanSpec,
  PLAN_LABELS,
} from '../../shared/health.ts';
import { isSponsorActive } from '../../shared/growth.ts';
import {
  buildSubscriptionDecisionNotificationCopy,
  buildSubscriptionUpdatedNotificationCopy,
} from '../../shared/notifications.ts';
import {
  computeRenewedExpirationDate,
  parseExpirationDateInput,
  parseStartDateInput,
} from '../../shared/subscription.ts';
import {
  approvePasswordRecoverySchema,
  createPaymentSchema,
  createSubscriptionSchema,
  rejectPasswordRecoverySchema,
  reviewRenewalRequestSchema,
  toggleSponsorSchema,
  updateSubscriptionSchema,
  updateUserActiveSchema,
  uuidParamSchema,
} from '../../shared/validation.ts';

function isPrismaNotFoundError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === 'P2025'
  );
}

function parsePaginationQuery(
  query: Record<string, unknown>,
  defaultLimit: number,
  maxLimit = 200,
): { limit: number; offset: number } {
  const rawLimit = Number(query.limit);
  const rawOffset = Number(query.offset);
  const limit = Number.isFinite(rawLimit)
    ? Math.max(1, Math.min(maxLimit, Math.trunc(rawLimit)))
    : defaultLimit;
  const offset = Number.isFinite(rawOffset)
    ? Math.max(0, Math.min(10000, Math.trunc(rawOffset)))
    : 0;
  return { limit, offset };
}

export interface AdminRouterDeps {
  getPrisma?: () => PrismaClient;
  authMiddleware?: RequestHandler;
  superAdminMiddleware?: RequestHandler;
  getRecoverySecret?: (prisma: PrismaClient) => Promise<string>;
}

export function createAdminRouter(deps: AdminRouterDeps = {}): Router {
  const getPrisma = deps.getPrisma ?? getPrismaClient;
  const authMiddleware = deps.authMiddleware ?? requireAuth;
  const superAdminMiddleware = deps.superAdminMiddleware ?? requireSuperAdmin;
  const getRecoverySecret = deps.getRecoverySecret ?? resolveJwtSecret;
  const router = Router();

  router.use(authMiddleware, superAdminMiddleware);

  router.get('/overview', async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const prisma = getPrismaClient();
      await syncExpiredSubscriptions(prisma);
      const [
        restaurantGroups,
        menuGroups,
        userGroups,
        totalOrders,
        subscriptionGroups,
        pendingRenewalRequestsCount,
        sponsoredRestaurantsCount,
        paymentsAggregate,
        recentPayments,
      ] = await Promise.all([
        prisma.restaurant.groupBy({
          by: ['status'],
          _count: { id: true },
        }),
        prisma.menu.groupBy({
          by: ['isPublished'],
          _count: { id: true },
        }),
        prisma.user.groupBy({
          by: ['isActive'],
          _count: { id: true },
        }),
        prisma.order.count(),
        prisma.subscription.groupBy({
          by: ['status', 'plan'],
          _count: { id: true },
        }),
        prisma.renewalRequest.count({ where: { status: 'PENDING' } }),
        prisma.restaurant.count({
          where: {
            isSponsoredFeature: true,
            OR: [{ sponsoredUntil: null }, { sponsoredUntil: { gte: new Date() } }],
          },
        }),
        prisma.payment.aggregate({
          _sum: { amountKz: true },
          _count: { id: true },
        }),
        prisma.payment.findMany({
          take: 5,
          orderBy: { paidAt: 'desc' },
          select: {
            id: true,
            amountKz: true,
            method: true,
            reference: true,
            paidAt: true,
            restaurant: {
              select: { id: true, name: true, slug: true },
            },
            subscription: {
              select: { id: true, plan: true },
            },
          },
        }),
      ]);

      const metrics = aggregateAdminOverviewMetrics({
        restaurantGroups,
        menuGroups,
        userGroups,
        subscriptionGroups,
        totalOrders,
        pendingRenewalRequestsCount,
        sponsoredRestaurantsCount,
        totalPaymentsCount: paymentsAggregate._count.id,
        totalRevenueKz: Number(paymentsAggregate._sum.amountKz ?? 0),
      });

      res.status(200).json({
        metrics,
        recentPayments: recentPayments.map((p) => ({
          ...p,
          amountKz: Number(p.amountKz),
        })),
      });
    } catch (error: unknown) {
      logServerError('admin_overview', error);
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Não foi possível carregar as métricas globais da plataforma.',
      });
    }
  });

  router.get('/users', async (req: AuthenticatedRequest, res: Response) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const role = typeof req.query.role === 'string' ? req.query.role.trim() : '';
    const { limit, offset } = parsePaginationQuery(req.query as Record<string, unknown>, 200, 200);

    try {
      const prisma = getPrismaClient();
      const whereClause: Record<string, unknown> = {};
      if (role === 'USER' || role === 'SUPER_ADMIN') {
        whereClause.globalRole = role;
      }
      if (search) {
        whereClause.OR = [
          { name: { contains: search, mode: 'insensitive' } },
          { email: { contains: search, mode: 'insensitive' } },
        ];
      }

      const [total, users] = await Promise.all([
        prisma.user.count({ where: whereClause }),
        prisma.user.findMany({
          where: whereClause,
          orderBy: { createdAt: 'desc' },
          take: limit,
          skip: offset,
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            globalRole: true,
            isActive: true,
            createdAt: true,
            _count: {
              select: {
                memberships: true,
                customerOrders: true,
              },
            },
          },
        }),
      ]);

      res.status(200).json({
        users,
        pagination: {
          total,
          limit,
          offset,
          hasMore: offset + users.length < total,
        },
      });
      } catch (error: unknown) {
        logServerError('admin_users_list', error, { requestId: res.locals.requestId });
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao listar utilizadores da plataforma.',
        });
      }
  });

  router.patch('/users/:id', async (req: AuthenticatedRequest, res: Response) => {
    const idCheck = uuidParamSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'ID de utilizador inválido.' });
      return;
    }

    const parsed = updateUserActiveSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Dados inválidos.' });
      return;
    }

    if (req.auth!.userId === idCheck.data && !parsed.data.isActive) {
      res.status(400).json({
        error: 'SELF_DEACTIVATION_BLOCKED',
        message: 'Não pode desactivar a sua própria conta Super Admin.',
      });
      return;
    }

    try {
      const prisma = getPrismaClient();
      const now = new Date();
      const updated = await prisma.$transaction(async (tx) => {
        const userRecord = await tx.user.update({
          where: { id: idCheck.data },
          data: {
            isActive: parsed.data.isActive,
            ...(parsed.data.isActive ? {} : { sessionsRevokedAt: now }),
          },
          select: {
            id: true,
            name: true,
            email: true,
            globalRole: true,
            isActive: true,
          },
        });
        if (!parsed.data.isActive) {
          await tx.userSession.updateMany({
            where: { userId: idCheck.data, revokedAt: null },
            data: { revokedAt: now },
          });
        }
        return userRecord;
      });

      await recordAuditLog(prisma, {
        actorUserId: req.auth!.userId,
        actorEmail: req.auth!.email,
        action: parsed.data.isActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
        entityType: 'USER',
        entityId: updated.id,
        metadata: {
          targetEmail: updated.email,
          isActive: updated.isActive,
        },
      });

      res.status(200).json({ user: updated });
    } catch (error: unknown) {
      if (isPrismaNotFoundError(error)) {
        res.status(404).json({
          error: 'NOT_FOUND',
          message: 'Utilizador não encontrado.',
        });
        return;
      }
      logServerError('admin_update_user', error);
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao actualizar utilizador na base de dados.',
      });
    }
  });

  router.get('/menus', async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const prisma = getPrismaClient();
      await syncExpiredSubscriptions(prisma);
      const menus = await prisma.menu.findMany({
        orderBy: { updatedAt: 'desc' },
        take: 200,
        select: {
          id: true,
          title: true,
          isPublished: true,
          publishedAt: true,
          updatedAt: true,
          _count: {
            select: { categories: true },
          },
          restaurant: {
            select: {
              id: true,
              name: true,
              slug: true,
              status: true,
              isSponsoredFeature: true,
              sponsoredUntil: true,
              _count: { select: { products: true } },
              subscriptions: {
                orderBy: { createdAt: 'desc' },
                take: 1,
                select: { id: true, plan: true, status: true },
              },
            },
          },
        },
      });

      res.status(200).json({ menus });
    } catch (error: unknown) {
      logServerError('admin_menus_list', error, { requestId: res.locals.requestId });
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Não foi possível carregar os cardápios da plataforma.',
      });
    }
  });

  router.patch('/restaurants/:id/sponsor', async (req: AuthenticatedRequest, res: Response) => {
    const idCheck = uuidParamSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'ID do restaurante inválido.' });
      return;
    }

    const parsed = toggleSponsorSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Dados inválidos.',
      });
      return;
    }

    try {
      const prisma = getPrismaClient();
      const sponsoredUntil = parsed.data.isSponsoredFeature
        ? computeRenewedExpirationDate(null, new Date(), parsed.data.sponsoredDays ?? 30)
        : null;

      const updated = await prisma.restaurant.update({
        where: { id: idCheck.data },
        data: {
          isSponsoredFeature: parsed.data.isSponsoredFeature,
          sponsoredUntil,
        },
        select: {
          id: true,
          name: true,
          slug: true,
          isSponsoredFeature: true,
          sponsoredUntil: true,
        },
      });

      await recordAuditLog(prisma, {
        actorUserId: req.auth!.userId,
        actorEmail: req.auth!.email,
        action: 'RESTAURANT_SPONSOR_UPDATED',
        entityType: 'RESTAURANT',
        entityId: updated.id,
        restaurantId: updated.id,
        metadata: {
          isSponsoredFeature: updated.isSponsoredFeature,
          sponsoredUntil: updated.sponsoredUntil?.toISOString() ?? null,
        },
      });

      res.status(200).json({
        restaurant: {
          ...updated,
          isSponsorActive: isSponsorActive(updated.isSponsoredFeature, updated.sponsoredUntil),
        },
      });
    } catch (error: unknown) {
      if (isPrismaNotFoundError(error)) {
        res.status(404).json({
          error: 'NOT_FOUND',
          message: 'Restaurante não encontrado.',
        });
        return;
      }
      logServerError('admin_toggle_sponsor', error);
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao actualizar destaque do restaurante.',
      });
    }
  });

  router.get('/renewal-requests', async (req: AuthenticatedRequest, res: Response) => {
    const statusParam = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const whereClause: Record<string, unknown> = {};
    if (statusParam === 'PENDING' || statusParam === 'APPROVED' || statusParam === 'REJECTED') {
      whereClause.status = statusParam;
    }

    try {
      const prisma = getPrismaClient();
      const requests = await prisma.renewalRequest.findMany({
        where: whereClause,
        orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
        take: 100,
        select: {
          id: true,
          restaurantId: true,
          subscriptionId: true,
          plan: true,
          billingCycle: true,
          amountKz: true,
          method: true,
          reference: true,
          proofUrl: true,
          notes: true,
          status: true,
          reviewedAt: true,
          createdAt: true,
          restaurant: {
            select: { id: true, name: true, slug: true, status: true },
          },
        },
      });

      res.status(200).json({
        renewalRequests: requests.map((item) => ({
          ...item,
          amountKz: Number(item.amountKz),
        })),
      });
      } catch (error: unknown) {
        logServerError('admin_renewal_requests_list', error, { requestId: res.locals.requestId });
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao carregar pedidos de renovação.',
        });
      }
  });

  router.patch('/renewal-requests/:id', async (req: AuthenticatedRequest, res: Response) => {
    const idCheck = uuidParamSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'ID inválido.' });
      return;
    }

    const parsed = reviewRenewalRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Dados de revisão inválidos.',
      });
      return;
    }

    try {
      const prisma = getPrismaClient();
      const requestRecord = await prisma.renewalRequest.findUnique({
        where: { id: idCheck.data },
        select: {
          id: true,
          restaurantId: true,
          subscriptionId: true,
          plan: true,
          billingCycle: true,
          amountKz: true,
          method: true,
          reference: true,
          notes: true,
          status: true,
          restaurant: {
            select: {
              name: true,
              slug: true,
            },
          },
        },
      });

      if (!requestRecord) {
        res.status(404).json({
          error: 'NOT_FOUND',
          message: 'Pedido de renovação não encontrado.',
        });
        return;
      }

      if (requestRecord.status !== 'PENDING') {
        res.status(409).json({
          error: 'ALREADY_REVIEWED',
          message: 'Este pedido de renovação já foi processado anteriormente.',
        });
        return;
      }

      const now = new Date();
      if (parsed.data.action === 'REJECT') {
        const rejected = await prisma.$transaction(async (tx) => {
          const claimed = await tx.renewalRequest.updateMany({
            where: { id: requestRecord.id, status: 'PENDING' },
            data: {
              status: 'REJECTED',
              reviewedByUserId: req.auth!.userId,
              reviewedAt: now,
              ...(parsed.data.notes ? { notes: parsed.data.notes } : {}),
            },
          });
          if (claimed.count === 0) {
            return null;
          }
          return tx.renewalRequest.findUniqueOrThrow({
            where: { id: requestRecord.id },
            select: {
              id: true,
              status: true,
              reviewedAt: true,
              notes: true,
            },
          });
        });

        if (!rejected) {
          res.status(409).json({
            error: 'ALREADY_REVIEWED',
            message: 'Este pedido de renovação já foi processado anteriormente.',
          });
          return;
        }

        await recordAuditLog(prisma, {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          action: 'RENEWAL_REJECTED',
          entityType: 'RENEWAL_REQUEST',
          entityId: rejected.id,
          restaurantId: requestRecord.restaurantId,
          metadata: {
            plan: requestRecord.plan,
            billingCycle: requestRecord.billingCycle,
            amountKz: Number(requestRecord.amountKz),
          },
        });

        const rejectCopy = buildSubscriptionDecisionNotificationCopy({
          restaurantName: requestRecord.restaurant.name,
          approved: false,
          planLabel: PLAN_LABELS[requestRecord.plan],
          notes: parsed.data.notes ?? null,
        });
        await notifyRestaurantMembers({
          prisma,
          restaurantId: requestRecord.restaurantId,
          restaurantName: requestRecord.restaurant.name,
          restaurantSlug: requestRecord.restaurant.slug,
          roles: ['RESTAURANT_ADMIN'],
          category: 'SUBSCRIPTION_ALERT',
          title: rejectCopy.title,
          message: rejectCopy.message,
          actionPath: '/painel?secao=billing',
          referenceId: rejected.id,
        });
        res.status(200).json({ renewalRequest: rejected });
        return;
      }

      const cycleSpec = getBillingCycleSpec(requestRecord.billingCycle);
      const planSpec = getCommercialPlanSpec(requestRecord.plan);

      const outcome = await prisma.$transaction(async (tx) => {
        const claimed = await tx.renewalRequest.updateMany({
          where: { id: requestRecord.id, status: 'PENDING' },
          data: {
            status: 'APPROVED',
            reviewedByUserId: req.auth!.userId,
            reviewedAt: now,
            ...(parsed.data.notes ? { notes: parsed.data.notes } : {}),
          },
        });
        if (claimed.count === 0) {
          return null;
        }

        const latestSub = requestRecord.subscriptionId
          ? await tx.subscription.findUnique({
              where: { id: requestRecord.subscriptionId },
              select: { id: true, expiresAt: true },
            })
          : await tx.subscription.findFirst({
              where: { restaurantId: requestRecord.restaurantId },
              orderBy: { createdAt: 'desc' },
              select: { id: true, expiresAt: true },
            });

        const nextExpiresAt = computeRenewedExpirationDate(
          latestSub?.expiresAt ?? null,
          now,
          cycleSpec.days,
        );

        const targetSub = latestSub
          ? await tx.subscription.update({
              where: { id: latestSub.id },
              data: {
                plan: requestRecord.plan,
                billingCycle: requestRecord.billingCycle,
                monthlyFeeKz: planSpec.monthlyFeeKz.toFixed(2),
                status: 'ACTIVE',
                expiresAt: nextExpiresAt,
              },
              select: { id: true, plan: true, status: true, expiresAt: true },
            })
          : await tx.subscription.create({
              data: {
                restaurantId: requestRecord.restaurantId,
                plan: requestRecord.plan,
                billingCycle: requestRecord.billingCycle,
                status: 'ACTIVE',
                setupFeeKz: '0.00',
                monthlyFeeKz: planSpec.monthlyFeeKz.toFixed(2),
                startsAt: now,
                expiresAt: nextExpiresAt,
                notes: 'Activada via aprovação de comprovativo',
              },
              select: { id: true, plan: true, status: true, expiresAt: true },
            });

        await tx.restaurant.update({
          where: { id: requestRecord.restaurantId },
          data: { status: 'ACTIVE' },
        });

        await tx.payment.create({
          data: {
            restaurantId: requestRecord.restaurantId,
            subscriptionId: targetSub.id,
            amountKz: Number(requestRecord.amountKz).toFixed(2),
            method: requestRecord.method,
            reference: requestRecord.reference,
            notes: `Renovação ${cycleSpec.label} aprovada`,
            recordedByUserId: req.auth!.userId,
            paidAt: now,
          },
        });

        const approved = await tx.renewalRequest.update({
          where: { id: requestRecord.id },
          data: {
            subscriptionId: targetSub.id,
          },
          select: {
            id: true,
            status: true,
            reviewedAt: true,
            notes: true,
          },
        });

        return { approved, subscription: targetSub };
      });

      if (!outcome) {
        res.status(409).json({
          error: 'ALREADY_REVIEWED',
          message: 'Este pedido de renovação já foi processado anteriormente.',
        });
        return;
      }

      await recordAuditLog(prisma, {
        actorUserId: req.auth!.userId,
        actorEmail: req.auth!.email,
        action: 'RENEWAL_APPROVED',
        entityType: 'RENEWAL_REQUEST',
        entityId: outcome.approved.id,
        restaurantId: requestRecord.restaurantId,
        metadata: {
          plan: outcome.subscription.plan,
          billingCycle: requestRecord.billingCycle,
          amountKz: Number(requestRecord.amountKz),
          subscriptionId: outcome.subscription.id,
        },
      });

      const approveCopy = buildSubscriptionDecisionNotificationCopy({
        restaurantName: requestRecord.restaurant.name,
        approved: true,
        planLabel: PLAN_LABELS[outcome.subscription.plan],
        expiresAt: outcome.subscription.expiresAt,
      });
      await notifyRestaurantMembers({
        prisma,
        restaurantId: requestRecord.restaurantId,
        restaurantName: requestRecord.restaurant.name,
        restaurantSlug: requestRecord.restaurant.slug,
        roles: ['RESTAURANT_ADMIN'],
        category: 'SUBSCRIPTION_ALERT',
        title: approveCopy.title,
        message: approveCopy.message,
        actionPath: '/painel?secao=billing',
        referenceId: outcome.approved.id,
      });

      res.status(200).json(outcome);
    } catch (error: unknown) {
      logServerError('admin_renewal_request_review', error, { requestId: res.locals.requestId });
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao processar pedido de renovação.',
      });
    }
  });

  router.get('/subscriptions', async (req: AuthenticatedRequest, res: Response) => {
    const statusParam = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const planParam = typeof req.query.plan === 'string' ? req.query.plan.trim() : '';
    const { limit, offset } = parsePaginationQuery(req.query as Record<string, unknown>, 200, 200);

    try {
      const prisma = getPrismaClient();
      await syncExpiredSubscriptions(prisma);
      const whereClause: Record<string, unknown> = {};
      if (
        statusParam === 'ACTIVE' ||
        statusParam === 'PAST_DUE' ||
        statusParam === 'SUSPENDED' ||
        statusParam === 'CANCELLED'
      ) {
        whereClause.status = statusParam;
      }
      if (planParam === 'START' || planParam === 'PRO' || planParam === 'PREMIUM') {
        whereClause.plan = planParam;
      }

      const [total, subscriptions] = await Promise.all([
        prisma.subscription.count({ where: whereClause }),
        prisma.subscription.findMany({
          where: whereClause,
          orderBy: { createdAt: 'desc' },
          take: limit,
          skip: offset,
          select: {
            id: true,
            restaurantId: true,
            plan: true,
            status: true,
            billingCycle: true,
            setupFeeKz: true,
            monthlyFeeKz: true,
            startsAt: true,
            expiresAt: true,
            notes: true,
            createdAt: true,
            updatedAt: true,
            restaurant: {
              select: {
                id: true,
                name: true,
                slug: true,
                status: true,
                isSponsoredFeature: true,
                sponsoredUntil: true,
              },
            },
          },
        }),
      ]);

      const subscriptionIds = subscriptions.map((sub) => sub.id);
      const paymentAggregateRows =
        subscriptionIds.length > 0
          ? await prisma.payment.groupBy({
              by: ['subscriptionId'],
              where: { subscriptionId: { in: subscriptionIds } },
              _sum: { amountKz: true },
              _count: { id: true },
            })
          : [];
      const paymentTotalsBySub = buildSubscriptionPaymentTotalsMap(paymentAggregateRows);

      res.status(200).json({
        subscriptions: subscriptions.map((sub) => {
          const totals = paymentTotalsBySub.get(sub.id);
          return {
            id: sub.id,
            restaurantId: sub.restaurantId,
            plan: sub.plan,
            status: sub.status,
            billingCycle: sub.billingCycle,
            setupFeeKz: Number(sub.setupFeeKz),
            monthlyFeeKz: Number(sub.monthlyFeeKz),
            startsAt: sub.startsAt,
            expiresAt: sub.expiresAt,
            notes: sub.notes,
            createdAt: sub.createdAt,
            updatedAt: sub.updatedAt,
            restaurant: sub.restaurant,
            paymentsCount: totals?.paymentsCount ?? 0,
            totalPaidKz: totals?.totalPaidKz ?? 0,
          };
        }),
        pagination: {
          total,
          limit,
          offset,
          hasMore: offset + subscriptions.length < total,
        },
      });
      } catch (error: unknown) {
        logServerError('admin_subscriptions_list', error, { requestId: res.locals.requestId });
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao listar assinaturas comerciais.',
        });
      }
  });

  router.post('/subscriptions', async (req: AuthenticatedRequest, res: Response) => {
    const parsed = createSubscriptionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Dados da assinatura inválidos.',
      });
      return;
    }

    const data = parsed.data;
    const planDefaults = getCommercialPlanSpec(data.plan);

    try {
      const prisma = getPrismaClient();
      const restaurant = await prisma.restaurant.findUnique({
        where: { id: data.restaurantId },
        select: { id: true },
      });

      if (!restaurant) {
        res.status(404).json({
          error: 'NOT_FOUND',
          message: 'Restaurante não encontrado.',
        });
        return;
      }

      const setupFee = data.setupFeeKz ?? planDefaults.setupFeeKz;
      const monthlyFee = data.monthlyFeeKz ?? planDefaults.monthlyFeeKz;
      const now = new Date();
      const parsedStartsAt = parseStartDateInput(data.startsAt) ?? now;
      const parsedExpiresAt = parseExpirationDateInput(data.expiresAt);
      const isAlreadyExpired = Boolean(parsedExpiresAt && parsedExpiresAt.getTime() < now.getTime());
      const resolvedStatus =
        isAlreadyExpired && (data.status === 'ACTIVE' || data.status === 'PAST_DUE')
          ? 'SUSPENDED'
          : data.status;

      const created = await prisma.$transaction(async (tx) => {
        const sub = await tx.subscription.create({
          data: {
            restaurantId: data.restaurantId,
            plan: data.plan,
            status: resolvedStatus,
            billingCycle: data.billingCycle ?? 'MONTHLY',
            setupFeeKz: setupFee.toFixed(2),
            monthlyFeeKz: monthlyFee.toFixed(2),
            startsAt: parsedStartsAt,
            expiresAt: parsedExpiresAt,
            notes: data.notes ?? null,
          },
          select: {
            id: true,
            restaurantId: true,
            plan: true,
            status: true,
            billingCycle: true,
            setupFeeKz: true,
            monthlyFeeKz: true,
            startsAt: true,
            expiresAt: true,
            notes: true,
            createdAt: true,
            updatedAt: true,
            restaurant: {
              select: {
                id: true,
                name: true,
                slug: true,
                status: true,
                isSponsoredFeature: true,
                sponsoredUntil: true,
              },
            },
          },
        });

        if (resolvedStatus === 'SUSPENDED' || resolvedStatus === 'CANCELLED') {
          await tx.restaurant.update({
            where: { id: data.restaurantId },
            data: { status: 'SUSPENDED' },
          });
          sub.restaurant.status = 'SUSPENDED';
        } else if (resolvedStatus === 'ACTIVE' && sub.restaurant.status === 'SUSPENDED') {
          await tx.restaurant.update({
            where: { id: data.restaurantId },
            data: { status: 'ACTIVE' },
          });
          sub.restaurant.status = 'ACTIVE';
        }

        return sub;
      });

      await recordAuditLog(prisma, {
        actorUserId: req.auth!.userId,
        actorEmail: req.auth!.email,
        action: 'SUBSCRIPTION_CREATED',
        entityType: 'SUBSCRIPTION',
        entityId: created.id,
        restaurantId: created.restaurantId,
        metadata: {
          plan: created.plan,
          status: created.status,
          monthlyFeeKz: Number(created.monthlyFeeKz),
        },
      });

      const createdSubCopy = buildSubscriptionUpdatedNotificationCopy({
        restaurantName: created.restaurant.name,
        planLabel: PLAN_LABELS[created.plan],
        statusLabel: created.status,
        expiresAt: created.expiresAt,
      });
      await notifyRestaurantMembers({
        prisma,
        restaurantId: created.restaurantId,
        restaurantName: created.restaurant.name,
        restaurantSlug: created.restaurant.slug,
        roles: ['RESTAURANT_ADMIN'],
        category: 'SUBSCRIPTION_ALERT',
        title: createdSubCopy.title,
        message: createdSubCopy.message,
        actionPath: '/painel?secao=billing',
        referenceId: created.id,
      });

      res.status(201).json({
        subscription: {
          ...created,
          setupFeeKz: Number(created.setupFeeKz),
          monthlyFeeKz: Number(created.monthlyFeeKz),
          paymentsCount: 0,
          totalPaidKz: 0,
        },
      });
      } catch (error: unknown) {
        logServerError('admin_subscription_create', error, { requestId: res.locals.requestId });
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Não foi possível criar a assinatura.',
        });
      }
  });

  router.patch('/subscriptions/:id', async (req: AuthenticatedRequest, res: Response) => {
    const idCheck = uuidParamSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'ID da assinatura inválido.' });
      return;
    }

    const parsed = updateSubscriptionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Dados de actualização inválidos.',
      });
      return;
    }

    const data = parsed.data;
    try {
      const prisma = getPrismaClient();
      const existing = await prisma.subscription.findUnique({
        where: { id: idCheck.data },
        select: {
          id: true,
          restaurantId: true,
          status: true,
          billingCycle: true,
          expiresAt: true,
          restaurant: { select: { status: true } },
        },
      });

      if (!existing) {
        res.status(404).json({
          error: 'NOT_FOUND',
          message: 'Assinatura não encontrada.',
        });
        return;
      }

      const now = new Date();
      let nextExpiresAt =
        data.expiresAt !== undefined
          ? parseExpirationDateInput(data.expiresAt)
          : existing.expiresAt;
      let nextStatus = data.status ?? existing.status;

      if (data.renewDays !== undefined) {
        nextExpiresAt = computeRenewedExpirationDate(existing.expiresAt, now, data.renewDays);
        nextStatus = 'ACTIVE';
      } else if (
        nextExpiresAt &&
        nextExpiresAt.getTime() < now.getTime() &&
        (nextStatus === 'ACTIVE' || nextStatus === 'PAST_DUE')
      ) {
        nextStatus = 'SUSPENDED';
      }

      const resolvedMonthlyFeeKz =
        data.monthlyFeeKz !== undefined
          ? data.monthlyFeeKz.toFixed(2)
          : data.plan !== undefined
            ? getCommercialPlanSpec(data.plan).monthlyFeeKz.toFixed(2)
            : undefined;

      const updated = await prisma.$transaction(async (tx) => {
        const sub = await tx.subscription.update({
          where: { id: existing.id },
          data: {
            ...(data.plan !== undefined ? { plan: data.plan } : {}),
            ...(data.billingCycle !== undefined ? { billingCycle: data.billingCycle } : {}),
            status: nextStatus,
            ...(data.setupFeeKz !== undefined ? { setupFeeKz: data.setupFeeKz.toFixed(2) } : {}),
            ...(resolvedMonthlyFeeKz !== undefined ? { monthlyFeeKz: resolvedMonthlyFeeKz } : {}),
            ...(data.startsAt !== undefined
              ? { startsAt: parseStartDateInput(data.startsAt) ?? now }
              : {}),
            ...(data.expiresAt !== undefined || data.renewDays !== undefined
              ? { expiresAt: nextExpiresAt }
              : {}),
            ...(data.notes !== undefined ? { notes: data.notes } : {}),
          },
          select: {
            id: true,
            restaurantId: true,
            plan: true,
            status: true,
            billingCycle: true,
            setupFeeKz: true,
            monthlyFeeKz: true,
            startsAt: true,
            expiresAt: true,
            notes: true,
            createdAt: true,
            updatedAt: true,
            restaurant: {
              select: {
                id: true,
                name: true,
                slug: true,
                status: true,
                isSponsoredFeature: true,
                sponsoredUntil: true,
              },
            },
          },
        });

        if (nextStatus === 'SUSPENDED' || nextStatus === 'CANCELLED') {
          const otherActive = await tx.subscription.count({
            where: {
              restaurantId: existing.restaurantId,
              id: { not: existing.id },
              status: 'ACTIVE',
              OR: [{ expiresAt: null }, { expiresAt: { gte: now } }],
            },
          });
          if (otherActive === 0) {
            await tx.restaurant.update({
              where: { id: existing.restaurantId },
              data: { status: 'SUSPENDED' },
            });
            sub.restaurant.status = 'SUSPENDED';
          }
        } else if (nextStatus === 'ACTIVE' && existing.restaurant.status === 'SUSPENDED') {
          await tx.restaurant.update({
            where: { id: existing.restaurantId },
            data: { status: 'ACTIVE' },
          });
          sub.restaurant.status = 'ACTIVE';
        }

        return sub;
      });

      await recordAuditLog(prisma, {
        actorUserId: req.auth!.userId,
        actorEmail: req.auth!.email,
        action: 'SUBSCRIPTION_UPDATED',
        entityType: 'SUBSCRIPTION',
        entityId: updated.id,
        restaurantId: updated.restaurantId,
        metadata: {
          plan: updated.plan,
          status: updated.status,
          monthlyFeeKz: Number(updated.monthlyFeeKz),
        },
      });

      const updatedSubCopy = buildSubscriptionUpdatedNotificationCopy({
        restaurantName: updated.restaurant.name,
        planLabel: PLAN_LABELS[updated.plan],
        statusLabel: updated.status,
        expiresAt: updated.expiresAt,
      });
      await notifyRestaurantMembers({
        prisma,
        restaurantId: updated.restaurantId,
        restaurantName: updated.restaurant.name,
        restaurantSlug: updated.restaurant.slug,
        roles: ['RESTAURANT_ADMIN'],
        category: 'SUBSCRIPTION_ALERT',
        title: updatedSubCopy.title,
        message: updatedSubCopy.message,
        actionPath: '/painel?secao=billing',
        referenceId: updated.id,
      });

      res.status(200).json({
        subscription: {
          ...updated,
          setupFeeKz: Number(updated.setupFeeKz),
          monthlyFeeKz: Number(updated.monthlyFeeKz),
        },
      });
      } catch (error: unknown) {
        logServerError('admin_subscription_update', error, { requestId: res.locals.requestId });
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Não foi possível actualizar a assinatura.',
        });
      }
  });

  router.get('/payments', async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const prisma = getPrismaClient();
      const payments = await prisma.payment.findMany({
        orderBy: { paidAt: 'desc' },
        take: 150,
        select: {
          id: true,
          restaurantId: true,
          subscriptionId: true,
          amountKz: true,
          method: true,
          reference: true,
          notes: true,
          paidAt: true,
          createdAt: true,
          restaurant: {
            select: { id: true, name: true, slug: true },
          },
          subscription: {
            select: { id: true, plan: true, status: true },
          },
        },
      });

      res.status(200).json({
        payments: payments.map((p) => ({
          ...p,
          amountKz: Number(p.amountKz),
        })),
      });
      } catch (error: unknown) {
        logServerError('admin_payments_list', error, { requestId: res.locals.requestId });
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao carregar pagamentos registados.',
        });
      }
  });

  router.post('/payments', async (req: AuthenticatedRequest, res: Response) => {
    const parsed = createPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Dados do pagamento inválidos.',
      });
      return;
    }

    const data = parsed.data;
    try {
      const prisma = getPrismaClient();
      const subscription = await prisma.subscription.findUnique({
        where: { id: data.subscriptionId },
        select: {
          id: true,
          restaurantId: true,
          status: true,
          expiresAt: true,
          restaurant: { select: { status: true } },
        },
      });

      if (!subscription) {
        res.status(404).json({
          error: 'NOT_FOUND',
          message: 'Assinatura não encontrada.',
        });
        return;
      }

      if (subscription.restaurantId !== data.restaurantId) {
        res.status(400).json({
          error: 'TENANT_MISMATCH',
          message: 'A assinatura seleccionada não pertence ao restaurante indicado.',
        });
        return;
      }

      const paidAtDate = parseStartDateInput(data.paidAt) ?? new Date();
      const renewDays = data.renewDays ?? 30;

      const result = await prisma.$transaction(async (tx) => {
        if (data.renewSubscription) {
          const renewedExpiresAt = computeRenewedExpirationDate(
            subscription.expiresAt,
            new Date(),
            renewDays,
          );
          await tx.subscription.update({
            where: { id: subscription.id },
            data: {
              status: 'ACTIVE',
              expiresAt: renewedExpiresAt,
            },
          });
          if (subscription.restaurant.status === 'SUSPENDED') {
            await tx.restaurant.update({
              where: { id: subscription.restaurantId },
              data: { status: 'ACTIVE' },
            });
          }
        }

        const payment = await tx.payment.create({
          data: {
            restaurantId: data.restaurantId,
            subscriptionId: data.subscriptionId,
            amountKz: data.amountKz.toFixed(2),
            method: data.method,
            reference: data.reference ?? null,
            notes: data.notes ?? null,
            recordedByUserId: req.auth!.userId,
            paidAt: paidAtDate,
          },
          select: {
            id: true,
            restaurantId: true,
            subscriptionId: true,
            amountKz: true,
            method: true,
            reference: true,
            notes: true,
            paidAt: true,
            createdAt: true,
            restaurant: {
              select: { id: true, name: true, slug: true },
            },
            subscription: {
              select: { id: true, plan: true, status: true },
            },
          },
        });

        return payment;
      });

      await recordAuditLog(prisma, {
        actorUserId: req.auth!.userId,
        actorEmail: req.auth!.email,
        action: 'PAYMENT_RECORDED',
        entityType: 'PAYMENT',
        entityId: result.id,
        restaurantId: result.restaurantId,
        metadata: {
          amountKz: Number(result.amountKz),
          method: result.method,
          subscriptionRenewed: Boolean(data.renewSubscription),
        },
      });

      res.status(201).json({
        payment: {
          ...result,
          amountKz: Number(result.amountKz),
        },
        subscriptionRenewed: Boolean(data.renewSubscription),
      });
      } catch (error: unknown) {
        logServerError('admin_payment_create', error, { requestId: res.locals.requestId });
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Não foi possível registar o pagamento manual.',
        });
      }
  });

  router.get('/orders', async (req: AuthenticatedRequest, res: Response) => {
    const statusParam = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const { limit, offset } = parsePaginationQuery(req.query as Record<string, unknown>, 100, 200);

    try {
      const prisma = getPrismaClient();
      const whereClause: Record<string, unknown> = {};
      if (
        statusParam === 'PENDING' ||
        statusParam === 'CONFIRMED' ||
        statusParam === 'PREPARING' ||
        statusParam === 'READY' ||
        statusParam === 'COMPLETED' ||
        statusParam === 'CANCELLED'
      ) {
        whereClause.status = statusParam;
      }

      const [total, orders] = await Promise.all([
        prisma.order.count({ where: whereClause }),
        prisma.order.findMany({
          where: whereClause,
          orderBy: { createdAt: 'desc' },
          take: limit,
          skip: offset,
          select: {
            id: true,
            orderNumber: true,
            customerName: true,
            customerPhone: true,
            fulfillmentType: true,
            deliveryFeeKz: true,
            totalKz: true,
            status: true,
            createdAt: true,
            restaurant: {
              select: { id: true, name: true, slug: true },
            },
            items: {
              select: {
                id: true,
                productName: true,
                selectedOptionsSummary: true,
                quantity: true,
                subtotalKz: true,
              },
            },
          },
        }),
      ]);

      res.status(200).json({
        orders: orders.map((order) => ({
          ...order,
          deliveryFeeKz: Number(order.deliveryFeeKz),
          totalKz: Number(order.totalKz),
          items: order.items.map((item) => ({
            ...item,
            subtotalKz: Number(item.subtotalKz),
          })),
        })),
        pagination: {
          total,
          limit,
          offset,
          hasMore: offset + orders.length < total,
        },
      });
      } catch (error: unknown) {
        logServerError('admin_orders_list', error, { requestId: res.locals.requestId });
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao carregar os pedidos globais.',
        });
      }
  });

  router.get('/audit-logs', async (req: AuthenticatedRequest, res: Response) => {
    const { limit, offset } = parsePaginationQuery(req.query as Record<string, unknown>, 100, 200);

    try {
      const prisma = getPrismaClient();
      const [total, auditLogs] = await Promise.all([
        prisma.auditLog.count(),
        prisma.auditLog.findMany({
          orderBy: { createdAt: 'desc' },
          take: limit,
          skip: offset,
          select: {
            id: true,
            actorUserId: true,
            actorEmail: true,
            action: true,
            entityType: true,
            entityId: true,
            restaurantId: true,
            metadata: true,
            createdAt: true,
          },
        }),
      ]);

      res.status(200).json({
        auditLogs,
        pagination: {
          total,
          limit,
          offset,
          hasMore: offset + auditLogs.length < total,
        },
      });
    } catch (error: unknown) {
      logServerError('admin_audit_logs', error);
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao carregar registos de auditoria.',
      });
    }
  });

  router.get('/diagnostic-leads', async (req: AuthenticatedRequest, res: Response) => {
    const { limit, offset } = parsePaginationQuery(req.query as Record<string, unknown>, 100, 200);

    try {
      const prisma = getPrismaClient();
      const [total, leads] = await Promise.all([
        prisma.commercialDiagnosticLead.count(),
        prisma.commercialDiagnosticLead.findMany({
          orderBy: { createdAt: 'desc' },
          take: limit,
          skip: offset,
          select: {
            id: true,
            businessType: true,
            orderChannel: true,
            dailyOrdersBucket: true,
            hasDigitalMenu: true,
            painPointsJson: true,
            recommendedPlan: true,
            contactName: true,
            contactPhone: true,
            restaurantName: true,
            city: true,
            sourcePage: true,
            status: true,
            createdAt: true,
          },
        }),
      ]);

      res.status(200).json({
        leads,
        pagination: {
          total,
          limit,
          offset,
          hasMore: offset + leads.length < total,
        },
      });
    } catch (error: unknown) {
      logServerError('admin_diagnostic_leads', error);
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao carregar leads de diagnóstico comercial.',
      });
    }
  });

  router.get('/password-recovery', async (req: AuthenticatedRequest, res: Response) => {
    const { limit, offset } = parsePaginationQuery(req.query as Record<string, unknown>, 50, 200);
    const status = parseRecoveryStatusFilter(req.query.status);

    try {
      const prisma = getPrisma();
      const data = await listPasswordRecoveries(prisma, { status, limit, offset });
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json(data);
    } catch (error: unknown) {
      logServerError('admin_password_recovery_list', error);
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao carregar pedidos de recuperação de acesso.',
      });
    }
  });

  router.post(
    '/password-recovery/:id/approve',
    async (req: AuthenticatedRequest, res: Response) => {
      const idParsed = uuidParamSchema.safeParse(req.params.id);
      if (!idParsed.success) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: 'Identificador de pedido inválido.',
        });
        return;
      }

      const bodyParsed = approvePasswordRecoverySchema.safeParse(req.body);
      if (!bodyParsed.success) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message:
            bodyParsed.error.issues[0]?.message ??
            'Confirme primeiro a validação da identidade do titular.',
        });
        return;
      }

      try {
        const prisma = getPrisma();
        const secret = await getRecoverySecret(prisma);
        const result = await approvePasswordRecovery(prisma, {
          requestId: idParsed.data,
          adminUserId: req.auth!.userId,
          adminEmail: req.auth!.email ?? null,
          secret,
        });

        if ('error' in result) {
          if (result.error === 'NOT_FOUND') {
            res.status(404).json({
              error: 'NOT_FOUND',
              message: 'Pedido de recuperação não encontrado.',
            });
            return;
          }
          if (result.error === 'USER_INACTIVE') {
            res.status(409).json({
              error: 'USER_INACTIVE',
              message: 'A conta associada a este pedido está desactivada.',
            });
            return;
          }
          res.status(409).json({
            error: 'INVALID_STATUS',
            message: 'Este pedido já não se encontra aberto para emissão de código.',
          });
          return;
        }

        res.setHeader('Cache-Control', 'no-store');
        res.status(200).json({
          requestId: result.requestId,
          userId: result.userId,
          email: result.email,
          status: result.status,
          issuedAt: result.issuedAt,
          expiresAt: result.expiresAt,
          recoveryCode: result.recoveryCode,
          message:
            'Código temporário emitido. Será exibido apenas esta vez e expira em 10 minutos.',
        });
      } catch (error: unknown) {
        logServerError('admin_password_recovery_approve', error);
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao emitir código de recuperação.',
        });
      }
    },
  );

  router.post(
    '/password-recovery/:id/reject',
    async (req: AuthenticatedRequest, res: Response) => {
      const idParsed = uuidParamSchema.safeParse(req.params.id);
      if (!idParsed.success) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: 'Identificador de pedido inválido.',
        });
        return;
      }

      const bodyParsed = rejectPasswordRecoverySchema.safeParse(req.body ?? {});
      if (!bodyParsed.success) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: bodyParsed.error.issues[0]?.message ?? 'Motivo de rejeição inválido.',
        });
        return;
      }

      try {
        const prisma = getPrisma();
        const result = await rejectPasswordRecovery(prisma, {
          requestId: idParsed.data,
          adminUserId: req.auth!.userId,
          adminEmail: req.auth!.email ?? null,
          reason: bodyParsed.data.reason,
        });

        if ('error' in result) {
          if (result.error === 'NOT_FOUND') {
            res.status(404).json({
              error: 'NOT_FOUND',
              message: 'Pedido de recuperação não encontrado.',
            });
            return;
          }
          res.status(409).json({
            error: 'INVALID_STATUS',
            message: 'Este pedido já foi encerrado anteriormente.',
          });
          return;
        }

        res.status(200).json({
          requestId: result.requestId,
          status: result.status,
          message: 'Pedido de recuperação rejeitado com sucesso.',
        });
      } catch (error: unknown) {
        logServerError('admin_password_recovery_reject', error);
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao rejeitar pedido de recuperação.',
        });
      }
    },
  );

  return router;
}
