import type { PrismaClient } from '../../generated/prisma/client.ts';
import type { NextFunction, Request, Response } from 'express';
import { parseServerEnv } from '../config/env.ts';
import { getPrismaClient } from '../db/prisma.ts';
import {
  getAuthorizedRestaurantMembership,
  type AuthenticatedRequest,
  type RestaurantBillingContext,
  type RestaurantRoleValue,
} from './auth.ts';
import {
  buildPlanUpgradeErrorBody,
  checkRestaurantBillingAccess,
} from '../services/subscriptionEnforcement.ts';
import { PLAN_LABELS } from '../../shared/health.ts';
import type { PlanFeatureKey } from '../../shared/planFeatures.ts';
import { SLUG_REGEX, uuidParamSchema } from '../../shared/validation.ts';

export type RestaurantIdSource = 'params' | 'query' | 'body';
export type StaffPermissionKey = 'canManageOrders' | 'canManageAvailability';

export interface PlanMiddlewareDeps {
  getPrisma?: () => PrismaClient;
  checkBilling?: typeof checkRestaurantBillingAccess;
  isDatabaseConfigured?: () => boolean;
}

export interface RequireRestaurantPlanOptions {
  source: RestaurantIdSource;
  paramName?: string;
  allowedRoles: readonly RestaurantRoleValue[];
  staffPermission?: StaffPermissionKey;
  requireActiveBilling?: boolean;
  requiredFeatures?: readonly PlanFeatureKey[];
  accessDeniedMessage?: string;
  staffDeniedMessage?: string;
  deps?: PlanMiddlewareDeps;
}

export interface RequirePlanFeatureOptions {
  source?: RestaurantIdSource;
  paramName?: string;
  deps?: PlanMiddlewareDeps;
}

export interface RequireResourcePlanOptions<TResource extends { restaurantId: string }> {
  paramName?: string;
  invalidIdMessage?: string;
  notFoundMessage?: string;
  resolveResource: (prisma: PrismaClient, resourceId: string) => Promise<TResource | null>;
  allowedRoles:
    | readonly RestaurantRoleValue[]
    | ((req: AuthenticatedRequest, resource: TResource) => readonly RestaurantRoleValue[]);
  staffPermission?:
    | StaffPermissionKey
    | ((req: AuthenticatedRequest, resource: TResource) => StaffPermissionKey | null);
  requireActiveBilling?: boolean;
  requiredFeatures?: readonly PlanFeatureKey[];
  accessDeniedMessage?: string;
  staffDeniedMessage?: string;
  deps?: PlanMiddlewareDeps;
}

export interface PublicRestaurantAccessContext {
  restaurant: {
    id: string;
    name: string;
    status: 'DRAFT' | 'ACTIVE' | 'SUSPENDED';
    menuId: string;
    settings: {
      whatsappNumber: string | null;
      acceptsDelivery: boolean;
      deliveryFeeKz: number | null;
      isOpenNow: boolean;
    } | null;
  };
  billing: RestaurantBillingContext;
}

export interface PublicSlugRequest extends Request {
  publicRestaurantAccess?: PublicRestaurantAccessContext;
}

export interface RequirePublicSlugPlanOptions {
  slugParamName?: string;
  requiredFeature?: PlanFeatureKey;
  unavailableMessage?: string;
  suspendedMessage?: string;
  resolvePublicRestaurant?: (
    prisma: PrismaClient,
    slug: string,
  ) => Promise<PublicRestaurantAccessContext['restaurant'] | null>;
  deps?: PlanMiddlewareDeps;
}

function defaultIsDatabaseConfigured(): boolean {
  return parseServerEnv(process.env).databaseConfigured;
}

function extractRawRestaurantId(
  req: Request,
  source: RestaurantIdSource,
  paramName?: string,
): unknown {
  const key = paramName ?? (source === 'params' ? 'id' : 'restaurantId');
  if (source === 'params') return req.params?.[key];
  if (source === 'query') return req.query?.[key];
  if (source === 'body' && typeof req.body === 'object' && req.body !== null) {
    return (req.body as Record<string, unknown>)[key];
  }
  return undefined;
}

/**
 * Middleware reutilizável que autentica o acesso multi-tenant ao restaurante,
 * valida permissões de STAFF (quando aplicável), resolve o estado da assinatura
 * e bloqueia contas suspensas ou rotas sem a funcionalidade no plano actual.
 */
export function requireRestaurantPlanContext(options: RequireRestaurantPlanOptions) {
  const getPrisma = options.deps?.getPrisma ?? getPrismaClient;
  const checkBilling = options.deps?.checkBilling ?? checkRestaurantBillingAccess;

  return async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    if (!req.auth) {
      res.status(401).json({
        error: 'UNAUTHORIZED',
        message: 'Autenticação necessária.',
      });
      return;
    }

    const rawId = extractRawRestaurantId(req, options.source, options.paramName);
    const parsedId = uuidParamSchema.safeParse(rawId);
    if (!parsedId.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message:
          options.source === 'query'
            ? 'Parâmetro restaurantId inválido ou em falta.'
            : 'Identificador do restaurante inválido.',
      });
      return;
    }

    const restaurantId = parsedId.data;
    const access = getAuthorizedRestaurantMembership(req.auth, restaurantId, options.allowedRoles);
    if (!access.allowed) {
      res.status(403).json({
        error: 'TENANT_ACCESS_DENIED',
        message:
          options.accessDeniedMessage ??
          'Não tem permissão para aceder ou alterar este estabelecimento.',
      });
      return;
    }

    if (
      options.staffPermission &&
      access.membership?.role === 'STAFF' &&
      !access.membership[options.staffPermission]
    ) {
      res.status(403).json({
        error: 'STAFF_PERMISSION_DENIED',
        message:
          options.staffDeniedMessage ??
          'A sua conta de funcionário não tem permissão para esta operação.',
      });
      return;
    }

    req.restaurantMembership = access.membership;

    try {
      const prisma = getPrisma();
      const billing = await checkBilling(prisma, restaurantId);
      const billingContext: RestaurantBillingContext = {
        restaurantId,
        ...billing,
      };
      req.restaurantBilling = billingContext;

      if (options.requireActiveBilling && !billingContext.allowed) {
        res.status(403).json({
          error: 'SUBSCRIPTION_SUSPENDED',
          message:
            billingContext.evaluation.message ??
            'Conta suspensa por falta de renovação da mensalidade.',
        });
        return;
      }

      if (options.requiredFeatures && options.requiredFeatures.length > 0) {
        for (const feature of options.requiredFeatures) {
          if (!billingContext.entitlements[feature]) {
            res
              .status(403)
              .json(buildPlanUpgradeErrorBody(feature, billingContext.effectivePlan));
            return;
          }
        }
      }

      next();
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Não foi possível validar o plano comercial deste estabelecimento.',
      });
    }
  };
}

/**
 * Middleware dedicada para exigir uma funcionalidade de plano específica (ex.: Start -> Pro -> Premium).
 * Reutiliza `req.restaurantBilling` quando já foi carregado por `requireRestaurantPlanContext`
 * ou `requireResourcePlanContext`, evitando consultas duplicadas à base de dados.
 */
export function requirePlanFeature(
  featureOrResolver: PlanFeatureKey | ((req: AuthenticatedRequest) => PlanFeatureKey | null),
  options?: RequirePlanFeatureOptions,
) {
  const getPrisma = options?.deps?.getPrisma ?? getPrismaClient;
  const checkBilling = options?.deps?.checkBilling ?? checkRestaurantBillingAccess;

  return async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    const feature =
      typeof featureOrResolver === 'function' ? featureOrResolver(req) : featureOrResolver;
    if (!feature) {
      next();
      return;
    }

    let billing = req.restaurantBilling;
    if (!billing) {
      const source = options?.source ?? 'params';
      const rawId = extractRawRestaurantId(req, source, options?.paramName);
      const parsedId = uuidParamSchema.safeParse(rawId);
      if (!parsedId.success) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: 'Identificador do restaurante inválido para verificação do plano.',
        });
        return;
      }

      try {
        const prisma = getPrisma();
        const evaluated = await checkBilling(prisma, parsedId.data);
        billing = {
          restaurantId: parsedId.data,
          ...evaluated,
        };
        req.restaurantBilling = billing;
      } catch {
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Não foi possível validar o plano comercial deste estabelecimento.',
        });
        return;
      }
    }

    if (!billing.entitlements[feature]) {
      res.status(403).json(buildPlanUpgradeErrorBody(feature, billing.effectivePlan));
      return;
    }

    next();
  };
}

/**
 * Middleware dedicada para impor o limite máximo de membros na equipa por plano
 * (Start: 1, Pro: até 3, Premium: ilimitado).
 */
export function requirePlanTeamQuota(deps?: {
  getPrisma?: () => PrismaClient;
  countMembers?: (prisma: PrismaClient, restaurantId: string) => Promise<number>;
}) {
  const getPrisma = deps?.getPrisma ?? getPrismaClient;
  const countMembers =
    deps?.countMembers ??
    ((prisma: PrismaClient, restaurantId: string) =>
      prisma.membership.count({ where: { restaurantId } }));

  return async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    const billing = req.restaurantBilling;
    if (!billing) {
      res.status(500).json({
        error: 'INTERNAL_ERROR',
        message: 'Contexto comercial do restaurante não inicializado.',
      });
      return;
    }

    const maxTeam = billing.entitlements.maxTeamMembers;
    if (maxTeam === null) {
      next();
      return;
    }

    try {
      const prisma = getPrisma();
      const currentCount = await countMembers(prisma, billing.restaurantId);
      if (currentCount >= maxTeam) {
        const requiredPlan = billing.effectivePlan === 'START' ? 'PRO' : 'PREMIUM';
        const nextLimitText =
          requiredPlan === 'PRO' ? 'até 3 utilizadores' : 'equipa ilimitada';
        res.status(403).json({
          error: 'PLAN_UPGRADE_REQUIRED',
          requiredPlan,
          currentPlan: billing.effectivePlan,
          feature: 'teamMembers',
          message: `O plano ${PLAN_LABELS[billing.effectivePlan]} permite no máximo ${maxTeam} membro(s) na equipa. Actualize para o plano ${PLAN_LABELS[requiredPlan]} para ter ${nextLimitText}.`,
        });
        return;
      }

      next();
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao validar o limite de equipa do plano actual.',
      });
    }
  };
}

/**
 * Middleware para rotas identificadas pelo ID de um recurso filho (produto, categoria,
 * menu, pedido, chamada de mesa ou cartão de fidelidade), resolvendo o restaurante dono,
 * validando o acesso multi-tenant e aplicando o bloqueio de assinatura/plano.
 */
export function requireResourcePlanContext<TResource extends { restaurantId: string }>(
  options: RequireResourcePlanOptions<TResource>,
) {
  const getPrisma = options.deps?.getPrisma ?? getPrismaClient;
  const checkBilling = options.deps?.checkBilling ?? checkRestaurantBillingAccess;
  const paramName = options.paramName ?? 'id';

  return async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    if (!req.auth) {
      res.status(401).json({
        error: 'UNAUTHORIZED',
        message: 'Autenticação necessária.',
      });
      return;
    }

    const idCheck = uuidParamSchema.safeParse(req.params?.[paramName]);
    if (!idCheck.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: options.invalidIdMessage ?? 'Identificador do recurso inválido.',
      });
      return;
    }

    try {
      const prisma = getPrisma();
      const resource = await options.resolveResource(prisma, idCheck.data);
      if (!resource) {
        res.status(404).json({
          error: 'NOT_FOUND',
          message: options.notFoundMessage ?? 'Recurso não encontrado.',
        });
        return;
      }

      const allowedRoles =
        typeof options.allowedRoles === 'function'
          ? options.allowedRoles(req, resource)
          : options.allowedRoles;

      const access = getAuthorizedRestaurantMembership(
        req.auth,
        resource.restaurantId,
        allowedRoles,
      );
      if (!access.allowed) {
        res.status(403).json({
          error: 'TENANT_ACCESS_DENIED',
          message:
            options.accessDeniedMessage ??
            'Sem permissão para alterar este recurso do estabelecimento.',
        });
        return;
      }

      const staffPerm =
        typeof options.staffPermission === 'function'
          ? options.staffPermission(req, resource)
          : (options.staffPermission ?? null);

      if (staffPerm && access.membership?.role === 'STAFF' && !access.membership[staffPerm]) {
        res.status(403).json({
          error: 'STAFF_PERMISSION_DENIED',
          message:
            options.staffDeniedMessage ??
            'A sua conta de funcionário não tem permissão para esta operação.',
        });
        return;
      }

      const billing = await checkBilling(prisma, resource.restaurantId);
      const billingContext: RestaurantBillingContext = {
        restaurantId: resource.restaurantId,
        ...billing,
      };
      req.restaurantMembership = access.membership;
      req.restaurantBilling = billingContext;
      req.resolvedResource = resource;

      if (options.requireActiveBilling && !billingContext.allowed) {
        res.status(403).json({
          error: 'SUBSCRIPTION_SUSPENDED',
          message:
            billingContext.evaluation.message ??
            'Conta suspensa por falta de renovação da mensalidade.',
        });
        return;
      }

      if (options.requiredFeatures && options.requiredFeatures.length > 0) {
        for (const feature of options.requiredFeatures) {
          if (!billingContext.entitlements[feature]) {
            res
              .status(403)
              .json(buildPlanUpgradeErrorBody(feature, billingContext.effectivePlan));
            return;
          }
        }
      }

      next();
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao validar permissões e plano deste recurso.',
      });
    }
  };
}

/**
 * Middleware para rotas públicas parametrizadas por `:slug` (ex.: pedidos WhatsApp
 * e chamadas de mesa) que valida disponibilidade, suspensão comercial e plano contratado.
 */
export function requirePublicSlugPlanAccess(options: RequirePublicSlugPlanOptions) {
  const isDbConfigured = options.deps?.isDatabaseConfigured ?? defaultIsDatabaseConfigured;
  const getPrisma = options.deps?.getPrisma ?? getPrismaClient;
  const checkBilling = options.deps?.checkBilling ?? checkRestaurantBillingAccess;
  const slugParamName = options.slugParamName ?? 'slug';

  const defaultResolve = async (
    prisma: PrismaClient,
    slug: string,
  ): Promise<PublicRestaurantAccessContext['restaurant'] | null> => {
    const record = await prisma.restaurant.findUnique({
      where: { slug },
      select: {
        id: true,
        name: true,
        status: true,
        settings: {
          select: {
            whatsappNumber: true,
            acceptsDelivery: true,
            deliveryFeeKz: true,
            isOpenNow: true,
          },
        },
        menus: {
          where: { isPublished: true },
          take: 1,
          select: { id: true },
        },
      },
    });
    if (!record || record.menus.length === 0) {
      return null;
    }
    return {
      id: record.id,
      name: record.name,
      status: record.status,
      menuId: record.menus[0].id,
      settings: record.settings
        ? {
            whatsappNumber: record.settings.whatsappNumber,
            acceptsDelivery: record.settings.acceptsDelivery,
            deliveryFeeKz:
              record.settings.deliveryFeeKz !== null
                ? Number(record.settings.deliveryFeeKz)
                : null,
            isOpenNow: record.settings.isOpenNow,
          }
        : null,
    };
  };

  const resolvePublic = options.resolvePublicRestaurant ?? defaultResolve;

  return async (
    req: PublicSlugRequest,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    if (!isDbConfigured()) {
      res.status(503).json({
        error: 'DATABASE_UNCONFIGURED',
        message: 'Base de dados PostgreSQL por configurar no servidor.',
      });
      return;
    }

    const slug = String(req.params?.[slugParamName] ?? '')
      .trim()
      .toLowerCase();
    if (!slug || !SLUG_REGEX.test(slug)) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'Identificador de restaurante inválido.',
      });
      return;
    }

    try {
      const prisma = getPrisma();
      const restaurant = await resolvePublic(prisma, slug);
      if (!restaurant) {
        res.status(404).json({
          error: 'MENU_UNAVAILABLE',
          message: options.unavailableMessage ?? 'Este cardápio não está disponível.',
        });
        return;
      }

      const billing = await checkBilling(prisma, restaurant.id);
      const billingContext: RestaurantBillingContext = {
        restaurantId: restaurant.id,
        ...billing,
      };

      if (!billingContext.allowed || restaurant.status === 'SUSPENDED') {
        res.status(403).json({
          error: 'RESTAURANT_SUSPENDED',
          message:
            options.suspendedMessage ??
            'Este estabelecimento encontra-se temporariamente indisponível.',
        });
        return;
      }

      if (
        options.requiredFeature &&
        !billingContext.entitlements[options.requiredFeature]
      ) {
        res
          .status(403)
          .json(
            buildPlanUpgradeErrorBody(options.requiredFeature, billingContext.effectivePlan),
          );
        return;
      }

      req.publicRestaurantAccess = {
        restaurant,
        billing: billingContext,
      };

      next();
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Não foi possível validar o plano comercial deste cardápio.',
      });
    }
  };
}
