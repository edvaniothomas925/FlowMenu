import type { NextFunction, Request, Response } from 'express';
import { parseServerEnv, resolveJwtSecret } from '../config/env.ts';
import { ensureAuthSchemaOnce } from '../db/authSchemaSync.ts';
import { getPrismaClient } from '../db/prisma.ts';
import { isTokenRevokedPersisted, verifyAccessToken } from '../security/jwt.ts';
import type { GlobalRoleValue } from '../security/jwt.ts';
import { logServerError } from '../security/logger.ts';
import type { AuthProviderType } from '../../types/auth.ts';
import type { PlanTierId } from '../../shared/health.ts';
import type { PlanEntitlements } from '../../shared/planFeatures.ts';
import type { SubscriptionEvaluationResult } from '../../shared/subscription.ts';
import { uuidParamSchema } from '../../shared/validation.ts';

export type RestaurantRoleValue = 'RESTAURANT_ADMIN' | 'STAFF';

export interface AuthMembershipContext {
  id: string;
  restaurantId: string;
  role: RestaurantRoleValue;
  canManageOrders: boolean;
  canManageAvailability: boolean;
}

export interface AuthContext {
  userId: string;
  name: string;
  email: string;
  phone: string | null;
  globalRole: GlobalRoleValue;
  authProvider?: AuthProviderType;
  onboardingCompleted?: boolean;
  hasPin?: boolean;
  tokenJti: string;
  tokenExp: number;
  memberships: AuthMembershipContext[];
}

export interface RestaurantBillingContext {
  restaurantId: string;
  allowed: boolean;
  evaluation: SubscriptionEvaluationResult;
  restaurantStatus: 'DRAFT' | 'ACTIVE' | 'SUSPENDED';
  effectivePlan: PlanTierId;
  entitlements: PlanEntitlements;
}

export interface AuthenticatedRequest extends Request {
  auth?: AuthContext;
  restaurantMembership?: AuthMembershipContext | null;
  restaurantBilling?: RestaurantBillingContext;
  resolvedResource?: unknown;
}

export function requireDatabaseConfigured(_req: Request, res: Response, next: NextFunction): void {
  const env = parseServerEnv(process.env);
  if (!env.databaseConfigured) {
    res.status(503).json({
      error: 'DATABASE_UNCONFIGURED',
      message:
        'Base de dados PostgreSQL por configurar. Defina DATABASE_URL (Neon) e execute npm run db:migrate.',
    });
    return;
  }
  next();
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return null;
  }
  const token = header.slice('Bearer '.length).trim();
  return token || null;
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'Autenticação necessária para aceder a este recurso.',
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

  try {
    const prisma = getPrismaClient();
    const jwtSecret = await resolveJwtSecret(prisma);
    const decoded = verifyAccessToken(token, jwtSecret);
    if (!decoded) {
      res.status(401).json({
        error: 'INVALID_TOKEN',
        message: 'Sessão inválida ou expirada. Inicie sessão novamente.',
      });
      return;
    }

    await ensureAuthSchemaOnce(prisma);
    const [isRevoked, user] = await Promise.all([
      isTokenRevokedPersisted(decoded.jti, prisma),
      prisma.user.findUnique({
        where: { id: decoded.sub },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          authProvider: true,
          pinHash: true,
          onboardingCompleted: true,
          globalRole: true,
          isActive: true,
          sessionsRevokedAt: true,
          memberships: {
            select: {
              id: true,
              restaurantId: true,
              role: true,
              canManageOrders: true,
              canManageAvailability: true,
            },
          },
        },
      }),
    ]);

    if (isRevoked) {
      res.status(401).json({
        error: 'INVALID_TOKEN',
        message: 'Sessão inválida ou expirada. Inicie sessão novamente.',
      });
      return;
    }

    if (!user || !user.isActive) {
      res.status(401).json({
        error: 'ACCOUNT_DISABLED',
        message: 'Conta de utilizador inexistente ou desactivada.',
      });
      return;
    }

    if (
      user.sessionsRevokedAt &&
      decoded.iat < Math.floor(user.sessionsRevokedAt.getTime() / 1000)
    ) {
      res.status(401).json({
        error: 'INVALID_TOKEN',
        message: 'Sessão terminada ou expirada. Inicie sessão novamente.',
      });
      return;
    }

    const normalizedProvider: AuthProviderType =
      user.authProvider === 'GOOGLE' || user.authProvider === 'HYBRID' ? user.authProvider : 'LOCAL';

    req.auth = {
      userId: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      globalRole: user.globalRole,
      authProvider: normalizedProvider,
      onboardingCompleted: user.onboardingCompleted,
      hasPin: Boolean(user.pinHash),
      tokenJti: decoded.jti,
      tokenExp: decoded.exp,
      memberships: user.memberships,
    };

    next();
  } catch (error: unknown) {
    logServerError('auth_middleware', error);
    res.status(503).json({
      error: 'DATABASE_UNAVAILABLE',
      message: 'Não foi possível verificar a sessão na base de dados PostgreSQL.',
    });
  }
}

export function requireSuperAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.auth) {
    res.status(401).json({ error: 'UNAUTHORIZED', message: 'Autenticação necessária.' });
    return;
  }
  if (req.auth.globalRole !== 'SUPER_ADMIN') {
    res.status(403).json({
      error: 'FORBIDDEN',
      message: 'Acesso reservado à equipa Super Admin da FlowBusiness.',
    });
    return;
  }
  next();
}

export function getAuthorizedRestaurantMembership(
  auth: AuthContext,
  restaurantId: string,
  allowedRoles: readonly RestaurantRoleValue[],
): { allowed: boolean; membership: AuthMembershipContext | null } {
  if (auth.globalRole === 'SUPER_ADMIN') {
    return { allowed: true, membership: null };
  }

  const membership = auth.memberships.find((m) => m.restaurantId === restaurantId);
  if (!membership || !allowedRoles.includes(membership.role)) {
    return { allowed: false, membership: null };
  }

  return { allowed: true, membership };
}

export function requireRestaurantAccess(allowedRoles: readonly RestaurantRoleValue[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      res.status(401).json({ error: 'UNAUTHORIZED', message: 'Autenticação necessária.' });
      return;
    }

    const parsedId = uuidParamSchema.safeParse(req.params.id);
    if (!parsedId.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'Identificador do restaurante inválido.',
      });
      return;
    }

    const check = getAuthorizedRestaurantMembership(req.auth, parsedId.data, allowedRoles);
    if (!check.allowed) {
      res.status(403).json({
        error: 'TENANT_ACCESS_DENIED',
        message: 'Não tem permissão para aceder ou alterar este estabelecimento.',
      });
      return;
    }

    req.restaurantMembership = check.membership;
    next();
  };
}
