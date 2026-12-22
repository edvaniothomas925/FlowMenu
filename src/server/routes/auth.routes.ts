import { createHash, randomBytes } from 'node:crypto';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import { Router } from 'express';
import type { Request, RequestHandler, Response } from 'express';
import { parseServerEnv, resolveAllowedOrigins, resolveJwtSecret } from '../config/env.ts';
import { ensureAuthSchemaOnce } from '../db/authSchemaSync.ts';
import { ensureCustomerExperienceSchemaOnce } from '../db/customerSchemaSync.ts';
import { getPrismaClient } from '../db/prisma.ts';
import { ensureDemoPlanAccounts } from '../db/seedDemoPlans.ts';
import {
  extractBearerToken,
  requireAuth,
  requireDatabaseConfigured,
} from '../middleware/auth.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import {
  buildGoogleAuthorizationUrl,
  createSignedGoogleOAuthState,
  isTrustedGoogleOrigin,
  renderGoogleFragmentBridgeHtml,
  resolveGoogleRedirectUri,
  resolveStrictGoogleOAuthContext,
  verifyGoogleIdToken,
  verifyGoogleOAuthState,
} from '../security/googleOAuth.ts';
import {
  consumeOneTimeNoncePersisted,
  revokeTokenPersisted,
  signAccessToken,
  verifyAccessToken,
} from '../security/jwt.ts';
import { logServerError, logServerWarn } from '../security/logger.ts';
import { hashPassword, verifyPassword } from '../security/password.ts';
import {
  createDistributedBruteForceGuard,
  createDistributedRateLimiter,
  getClientIp,
} from '../security/rateLimit.ts';
import {
  clearPersistentSessionCookie,
  createPersistedUserSession,
  hashSessionToken,
  parseCookieHeader,
  PERSISTENT_SESSION_SECONDS,
  resolveRequestOrigin,
  revokePersistedSessionByRawToken,
  SESSION_COOKIE_NAME,
  setPersistentSessionCookie,
  verifyCookieCsrf,
} from '../security/session.ts';
import { recordAuditLog } from '../services/auditLog.ts';
import { DEMO_ACCOUNT_EMAILS } from '../../shared/demoAccounts.ts';
import { FREE_TRIAL_DAYS, getCommercialPlanSpec } from '../../shared/health.ts';
import {
  bootstrapSuperAdminSchema,
  completeGoogleOnboardingSchema,
  demoLoginSchema,
  forgotPasswordSchema,
  googleIdTokenVerifySchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  slugifyRestaurantName,
  verifyPinSchema,
} from '../../shared/validation.ts';
import type { AuthProviderType, AuthUser } from '../../types/auth.ts';

const authLimiter = createDistributedRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 35,
  keyPrefix: 'auth_oauth',
  message: 'Demasiadas tentativas de autenticação. Aguarde alguns minutos.',
});

const passwordRouteLimiter = createDistributedRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 25,
  keyPrefix: 'auth_login_ip',
  message: 'Demasiadas tentativas de início de sessão a partir deste dispositivo. Aguarde alguns minutos.',
});

const demoLoginLimiter = createDistributedRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 45,
  keyPrefix: 'auth_demo_login',
  message: 'Demasiados acessos rápidos de demonstração. Aguarde alguns minutos.',
});

const registerLimiter = createDistributedRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 15,
  keyPrefix: 'auth_register',
  message: 'Demasiados pedidos de criação de conta num curto período. Aguarde alguns minutos.',
});

const bootstrapLimiter = createDistributedRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 10,
  keyPrefix: 'auth_bootstrap',
  message: 'Demasiadas tentativas de activação de Super Admin. Aguarde alguns minutos.',
});

const pinSetupLimiter = createDistributedRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 10,
  keyPrefix: 'auth_pin_setup',
  keyGenerator: (req) => {
    const userId = (req as AuthenticatedRequest).auth?.userId ?? 'anon';
    return `${userId}:${getClientIp(req)}`;
  },
  message: 'Demasiadas tentativas de configuração de conta/PIN. Aguarde alguns minutos.',
});

const pinVerifyLimiter = createDistributedRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 12,
  keyPrefix: 'auth_pin_verify',
  keyGenerator: (req) => {
    const userId = (req as AuthenticatedRequest).auth?.userId ?? 'anon';
    return `${userId}:${getClientIp(req)}`;
  },
  message: 'Demasiadas tentativas de validação do PIN. Aguarde alguns minutos.',
});

const passwordBruteForceGuard = createDistributedBruteForceGuard({
  windowMs: 15 * 60 * 1000,
  blockDurationMs: 15 * 60 * 1000,
  maxFailuresPerTarget: 5,
  maxFailuresPerIp: 15,
  keyPrefix: 'pwd_bruteforce',
  lockoutMessagePrefix: 'Demasiadas tentativas falhadas de palavra-passe.',
});

const pinBruteForceGuard = createDistributedBruteForceGuard({
  windowMs: 15 * 60 * 1000,
  blockDurationMs: 15 * 60 * 1000,
  maxFailuresPerTarget: 5,
  maxFailuresPerIp: 10,
  keyPrefix: 'pin_bruteforce',
  lockoutMessagePrefix: 'Demasiadas tentativas falhadas de PIN de segurança.',
});

const refreshLimiter = createDistributedRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 60,
  keyPrefix: 'auth_refresh',
  message: 'Demasiados pedidos de renovação de sessão. Aguarde alguns instantes.',
});

const forgotPasswordLimiter = createDistributedRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 6,
  keyPrefix: 'auth_forgot_pwd',
  message: 'Demasiados pedidos de recuperação de palavra-passe. Aguarde alguns minutos.',
});


function normalizeProvider(value: string | null | undefined): AuthProviderType {
  if (value === 'GOOGLE' || value === 'HYBRID') return value;
  return 'LOCAL';
}

function toAuthUserDto(record: {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  globalRole: 'USER' | 'SUPER_ADMIN';
  authProvider: string;
  onboardingCompleted: boolean;
  pinHash: string | null;
  memberships: AuthUser['memberships'];
}): AuthUser {
  return {
    id: record.id,
    name: record.name,
    email: record.email,
    phone: record.phone,
    globalRole: record.globalRole,
    authProvider: normalizeProvider(record.authProvider),
    onboardingCompleted: record.onboardingCompleted,
    hasPin: Boolean(record.pinHash),
    memberships: record.memberships,
  };
}

export interface AuthRouterDeps {
  getPrisma?: () => PrismaClient;
  authMiddleware?: RequestHandler;
  requireDb?: RequestHandler;
}

export function createAuthRouter(deps: AuthRouterDeps = {}): Router {
  const getPrisma = deps.getPrisma ?? getPrismaClient;
  const authMiddleware = deps.authMiddleware ?? requireAuth;
  const requireDb = deps.requireDb ?? requireDatabaseConfigured;
  const router = Router();

  router.get('/bootstrap-status', async (_req: Request, res: Response) => {
    const env = parseServerEnv(process.env);
    if (!env.databaseConfigured) {
      res.status(200).json({
        databaseConfigured: false,
        hasSuperAdmin: false,
        canBootstrapSuperAdmin: false,
        googleAuthEnabled: env.googleAuthConfigured,
        demoAccountsEnabled: env.demoAccountsEnabled,
      });
      return;
    }

    try {
      const prisma = getPrismaClient();
      const count = await prisma.user.count({
        where: { globalRole: 'SUPER_ADMIN' },
      });
      res.status(200).json({
        databaseConfigured: true,
        hasSuperAdmin: count > 0,
        canBootstrapSuperAdmin: count === 0,
        googleAuthEnabled: env.googleAuthConfigured,
        demoAccountsEnabled: env.demoAccountsEnabled,
      });
    } catch {
      res.status(200).json({
        databaseConfigured: true,
        hasSuperAdmin: false,
        canBootstrapSuperAdmin: false,
        googleAuthEnabled: env.googleAuthConfigured,
        demoAccountsEnabled: env.demoAccountsEnabled,
        schemaPending: true,
      });
    }
  });

  router.post(
    '/bootstrap-super-admin',
    bootstrapLimiter,
    requireDatabaseConfigured,
    async (req: Request, res: Response) => {
      const parsed = bootstrapSuperAdminSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Dados inválidos.',
        });
        return;
      }

      if (!(await passwordBruteForceGuard.check(req, res, parsed.data.email))) {
        return;
      }

      try {
        const prisma = getPrismaClient();
        await ensureAuthSchemaOnce(prisma);

        const outcome = await prisma.$transaction(async (tx) => {
          const existingSuperAdmins = await tx.user.count({
            where: { globalRole: 'SUPER_ADMIN' },
          });
          if (existingSuperAdmins > 0) {
            return { error: 'SUPER_ADMIN_EXISTS' as const };
          }

          const existingUser = await tx.user.findUnique({
            where: { email: parsed.data.email },
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
              passwordHash: true,
              authProvider: true,
              pinHash: true,
              onboardingCompleted: true,
              isActive: true,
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
          });

          if (existingUser) {
            if (!existingUser.isActive) {
              return { error: 'ACCOUNT_DISABLED' as const };
            }

            if (
              !existingUser.passwordHash ||
              !(await verifyPassword(parsed.data.password, existingUser.passwordHash))
            ) {
              return { error: 'INVALID_EXISTING_PASSWORD' as const };
            }

            const promoted = await tx.user.update({
              where: { id: existingUser.id },
              data: { globalRole: 'SUPER_ADMIN', onboardingCompleted: true },
              select: {
                id: true,
                name: true,
                email: true,
                phone: true,
                globalRole: true,
                authProvider: true,
                pinHash: true,
                onboardingCompleted: true,
              },
            });

            return {
              status: 200 as const,
              user: toAuthUserDto({ ...promoted, memberships: existingUser.memberships }),
            };
          }

          const passwordHash = await hashPassword(parsed.data.password);
          const createdUser = await tx.user.create({
            data: {
              name: parsed.data.name,
              email: parsed.data.email,
              passwordHash,
              authProvider: 'LOCAL',
              onboardingCompleted: true,
              globalRole: 'SUPER_ADMIN',
            },
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
              globalRole: true,
              authProvider: true,
              pinHash: true,
              onboardingCompleted: true,
            },
          });

          return {
            status: 201 as const,
            user: toAuthUserDto({ ...createdUser, memberships: [] }),
          };
        });

        if ('error' in outcome) {
          if (outcome.error === 'SUPER_ADMIN_EXISTS') {
            res.status(409).json({
              error: 'SUPER_ADMIN_EXISTS',
              message: 'Já existe um Super Admin configurado na plataforma.',
            });
            return;
          }
          if (outcome.error === 'ACCOUNT_DISABLED') {
            res.status(403).json({
              error: 'ACCOUNT_DISABLED',
              message: 'Esta conta encontra-se desactivada.',
            });
            return;
          }
          const failureStatus = await passwordBruteForceGuard.recordFailure(req, parsed.data.email);
          if (failureStatus.locked) {
            passwordBruteForceGuard.sendLockoutResponse(res, failureStatus.retryAfterSec);
            return;
          }
          res.status(401).json({
            error: 'INVALID_CREDENTIALS',
            message:
              'Já existe uma conta com este email. Introduza a mesma palavra-passe dessa conta para a activar como Super Admin, ou utilize outro email.',
          });
          return;
        }

        await passwordBruteForceGuard.recordSuccess(req, parsed.data.email);

        const jwtSecret = await resolveJwtSecret(prisma);
        const token = signAccessToken(
          { userId: outcome.user.id, email: outcome.user.email, role: outcome.user.globalRole },
          jwtSecret,
        );

        res.status(outcome.status).json({
          token,
          user: outcome.user,
        });
      } catch (error: unknown) {
        logServerError('auth_bootstrap', error);
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Não foi possível criar o Super Admin. Confirme se as tabelas Prisma já foram aplicadas.',
        });
      }
    },
  );

  router.post(
    '/register',
    registerLimiter,
    requireDatabaseConfigured,
    async (req: Request, res: Response) => {
      const parsed = registerSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Dados de registo inválidos.',
        });
        return;
      }

      try {
        const env = parseServerEnv(process.env);
        const prisma = getPrismaClient();
        await ensureAuthSchemaOnce(prisma);

        const existing = await prisma.user.findUnique({
          where: { email: parsed.data.email },
          select: { id: true },
        });
        if (existing) {
          res.status(409).json({
            error: 'EMAIL_EXISTS',
            message: 'Já existe uma conta registada com este email.',
          });
          return;
        }

        const passwordHash = await hashPassword(parsed.data.password);
        const restaurantName = parsed.data.restaurantName?.trim() || '';
        const phone = parsed.data.phone?.trim() || null;

        const result = await prisma.$transaction(async (tx) => {
          const user = await tx.user.create({
            data: {
              name: parsed.data.name,
              email: parsed.data.email,
              phone,
              passwordHash,
              authProvider: 'LOCAL',
              onboardingCompleted: true,
              globalRole: 'USER',
            },
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
              globalRole: true,
              authProvider: true,
              pinHash: true,
              onboardingCompleted: true,
            },
          });

          if (!restaurantName) {
            return { user, memberships: [] };
          }

          const baseSlug = slugifyRestaurantName(restaurantName) || 'restaurante';
          let candidateSlug = baseSlug;
          const slugMatch = await tx.restaurant.findUnique({
            where: { slug: candidateSlug },
            select: { id: true },
          });
          if (slugMatch) {
            candidateSlug = `${baseSlug}-${randomBytes(2).toString('hex')}`;
          }

          const proPlanSpec = getCommercialPlanSpec('PRO');
          const trialNow = new Date();
          const trialExpiresAt = new Date(
            trialNow.getTime() + FREE_TRIAL_DAYS * 24 * 60 * 60 * 1000,
          );
          trialExpiresAt.setUTCHours(23, 59, 59, 999);

          const restaurant = await tx.restaurant.create({
            data: {
              name: restaurantName,
              slug: candidateSlug,
              status: 'ACTIVE',
              menus: {
                create: { title: 'Cardápio Principal', isPublished: false },
              },
              theme: { create: {} },
              settings: {
                create: {
                  city: 'Luanda',
                  ...(phone ? { phone, whatsappNumber: phone } : {}),
                },
              },
              subscriptions: {
                create: {
                  plan: 'PRO',
                  status: 'ACTIVE',
                  billingCycle: 'MONTHLY',
                  setupFeeKz: '0.00',
                  monthlyFeeKz: proPlanSpec.monthlyFeeKz.toFixed(2),
                  startsAt: trialNow,
                  expiresAt: trialExpiresAt,
                  notes: `Teste piloto gratuito de ${FREE_TRIAL_DAYS} dias (Plano Pro · 0 Kz implantação)`,
                },
              },
            },
            select: { id: true, name: true, slug: true, status: true },
          });

          const membership = await tx.membership.create({
            data: {
              userId: user.id,
              restaurantId: restaurant.id,
              role: 'RESTAURANT_ADMIN',
              canManageOrders: true,
              canManageAvailability: true,
            },
            select: {
              id: true,
              restaurantId: true,
              role: true,
              canManageOrders: true,
              canManageAvailability: true,
            },
          });

          return { user, memberships: [membership], restaurant };
        });

        const jwtSecret = await resolveJwtSecret(prisma);
        const token = signAccessToken(
          { userId: result.user.id, email: result.user.email, role: result.user.globalRole },
          jwtSecret,
        );

        if (parsed.data.rememberMe) {
          const persisted = await createPersistedUserSession(prisma, result.user.id);
          setPersistentSessionCookie(req, res, persisted.rawToken, env.appUrl);
        }

        res.status(201).json({
          token,
          user: toAuthUserDto({
            ...result.user,
            memberships: result.memberships,
          }),
        });
      } catch (error: unknown) {
        if (
          typeof error === 'object' &&
          error !== null &&
          'code' in error &&
          (error as { code?: unknown }).code === 'P2002'
        ) {
          res.status(409).json({
            error: 'EMAIL_EXISTS',
            message: 'Já existe uma conta registada com este email.',
          });
          return;
        }
        logServerError('auth_register', error);
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao registar conta na base de dados PostgreSQL.',
        });
      }
    },
  );

  router.post(
    '/login',
    passwordRouteLimiter,
    requireDatabaseConfigured,
    async (req: Request, res: Response) => {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Credenciais inválidas.',
        });
        return;
      }

      if (!(await passwordBruteForceGuard.check(req, res, parsed.data.email))) {
        return;
      }

      try {
        const env = parseServerEnv(process.env);
        const prisma = getPrismaClient();
        await ensureAuthSchemaOnce(prisma);

        const user = await prisma.user.findUnique({
          where: { email: parsed.data.email },
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            passwordHash: true,
            authProvider: true,
            pinHash: true,
            onboardingCompleted: true,
            globalRole: true,
            isActive: true,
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
        });

        if (
          !user ||
          !user.passwordHash ||
          !(await verifyPassword(parsed.data.password, user.passwordHash))
        ) {
          const failureStatus = await passwordBruteForceGuard.recordFailure(req, parsed.data.email);
          if (failureStatus.locked) {
            passwordBruteForceGuard.sendLockoutResponse(res, failureStatus.retryAfterSec);
            return;
          }
          res.setHeader('X-RateLimit-Remaining', String(failureStatus.remainingAttempts));
          res.status(401).json({
            error: 'INVALID_CREDENTIALS',
            message: 'Email ou palavra-passe incorrectos.',
          });
          return;
        }

        if (!user.isActive) {
          res.status(403).json({
            error: 'ACCOUNT_DISABLED',
            message: 'Esta conta encontra-se desactivada. Contacte a FlowBusiness.',
          });
          return;
        }

        await passwordBruteForceGuard.recordSuccess(req, parsed.data.email);

        const jwtSecret = await resolveJwtSecret(prisma);
        const token = signAccessToken(
          { userId: user.id, email: user.email, role: user.globalRole },
          jwtSecret,
        );

        if (parsed.data.rememberMe) {
          const persisted = await createPersistedUserSession(prisma, user.id);
          setPersistentSessionCookie(req, res, persisted.rawToken, env.appUrl);
        }

        res.status(200).json({
          token,
          user: toAuthUserDto(user),
        });
      } catch (error: unknown) {
        logServerError('auth_login', error);
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Não foi possível validar as credenciais no PostgreSQL.',
        });
      }
    },
  );

  router.post(
    '/demo-login',
    demoLoginLimiter,
    requireDatabaseConfigured,
    async (req: Request, res: Response) => {
      const env = parseServerEnv(process.env);
      if (!env.demoAccountsEnabled) {
        res.status(403).json({
          error: 'DEMO_ACCOUNTS_DISABLED',
          message: 'O acesso rápido com contas de demonstração está desactivado neste ambiente.',
        });
        return;
      }

      const parsed = demoLoginSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Conta de demonstração inválida.',
        });
        return;
      }

      const targetEmail = DEMO_ACCOUNT_EMAILS[parsed.data.accountKey];

      try {
        const prisma = getPrismaClient();
        await ensureAuthSchemaOnce(prisma);
        await ensureCustomerExperienceSchemaOnce(prisma);
        await ensureDemoPlanAccounts(prisma);

        const user = await prisma.user.findUnique({
          where: { email: targetEmail },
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
        });

        const expectsRestaurant = parsed.data.accountKey !== 'CUSTOMER';
        const hasMatchingRole = expectsRestaurant
          ? Boolean(user && user.memberships.length > 0)
          : Boolean(user && user.memberships.length === 0);

        if (!user || !user.isActive || user.globalRole !== 'USER' || !hasMatchingRole) {
          res.status(403).json({
            error: 'DEMO_ACCOUNT_UNAVAILABLE',
            message: 'Esta conta de demonstração não se encontra disponível.',
          });
          return;
        }

        const jwtSecret = await resolveJwtSecret(prisma);
        const token = signAccessToken(
          { userId: user.id, email: user.email, role: user.globalRole },
          jwtSecret,
        );

        if (parsed.data.rememberMe !== false) {
          const persisted = await createPersistedUserSession(prisma, user.id);
          setPersistentSessionCookie(req, res, persisted.rawToken, env.appUrl);
        }

        res.status(200).json({
          token,
          user: toAuthUserDto(user),
        });
      } catch (error: unknown) {
        logServerError('auth_demo_login', error);
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Não foi possível iniciar a conta de demonstração.',
        });
      }
    },
  );

  router.post('/refresh', refreshLimiter, async (req: Request, res: Response) => {
    const env = parseServerEnv(process.env);
    const allowedOrigins = resolveAllowedOrigins(process.env, env);

    if (!verifyCookieCsrf(req, allowedOrigins, env.allowDevOrigins)) {
      res.status(403).json({
        error: 'CSRF_FORBIDDEN',
        message: 'Pedido de renovação de sessão recusado pela protecção CSRF.',
      });
      return;
    }

    if (!env.databaseConfigured) {
      res.status(200).json({ authenticated: false, token: null, user: null });
      return;
    }

    const cookies = parseCookieHeader(req.headers.cookie);
    const rawSessionToken = cookies[SESSION_COOKIE_NAME];
    if (!rawSessionToken) {
      res.status(200).json({ authenticated: false, token: null, user: null });
      return;
    }

    try {
      const prisma = getPrismaClient();
      await ensureAuthSchemaOnce(prisma);

      const tokenHash = hashSessionToken(rawSessionToken);
      const session = await prisma.userSession.findUnique({
        where: { tokenHash },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
              globalRole: true,
              authProvider: true,
              pinHash: true,
              onboardingCompleted: true,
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
          },
        },
      });

      const now = new Date();
      const sessionInvalidatedByRevocation = Boolean(
        session?.user?.sessionsRevokedAt &&
          session.createdAt <= session.user.sessionsRevokedAt,
      );
      if (
        !session ||
        session.revokedAt !== null ||
        session.expiresAt <= now ||
        !session.user ||
        !session.user.isActive ||
        sessionInvalidatedByRevocation
      ) {
        clearPersistentSessionCookie(req, res, env.appUrl);
        res.status(200).json({ authenticated: false, token: null, user: null });
        return;
      }

      // Sliding expiration extension on active return visits
      const extendedExpiresAt = new Date(now.getTime() + PERSISTENT_SESSION_SECONDS * 1000);
      await prisma.userSession
        .update({
          where: { id: session.id },
          data: { expiresAt: extendedExpiresAt },
        })
        .catch(() => {});

      const jwtSecret = await resolveJwtSecret(prisma);
      const accessToken = signAccessToken(
        {
          userId: session.user.id,
          email: session.user.email,
          role: session.user.globalRole,
        },
        jwtSecret,
      );

      setPersistentSessionCookie(req, res, rawSessionToken, env.appUrl);

      res.status(200).json({
        authenticated: true,
        token: accessToken,
        user: toAuthUserDto(session.user),
      });
    } catch {
      res.status(200).json({ authenticated: false, token: null, user: null });
    }
  });

  router.post('/logout', async (req: Request, res: Response) => {
    const env = parseServerEnv(process.env);
    const prisma = env.databaseConfigured ? getPrismaClient() : undefined;

    const token = extractBearerToken(req);
    if (token) {
      try {
        const jwtSecret = await resolveJwtSecret(prisma);
        const decoded = verifyAccessToken(token, jwtSecret);
        if (decoded) {
          await revokeTokenPersisted(decoded.jti, decoded.exp, prisma);
        }
      } catch {
        // Ignore DB error on logout cleanup
      }
    }

    const cookies = parseCookieHeader(req.headers.cookie);
    const rawSessionToken = cookies[SESSION_COOKIE_NAME];
    const allowedOrigins = resolveAllowedOrigins(process.env, env);
    if (rawSessionToken && verifyCookieCsrf(req, allowedOrigins, env.allowDevOrigins)) {
      if (prisma) {
        await revokePersistedSessionByRawToken(prisma, rawSessionToken);
      }
      clearPersistentSessionCookie(req, res, env.appUrl);
    }

    res.status(200).json({ loggedOut: true });
  });

  router.get('/google/url', authLimiter, requireDatabaseConfigured, async (req: Request, res: Response) => {
    const env = parseServerEnv(process.env);
    if (!env.googleAuthConfigured || !env.googleClientId) {
      res.status(503).json({
        error: 'GOOGLE_OAUTH_UNCONFIGURED',
        message:
          'O login com Google ainda não está activado no servidor (configure GOOGLE_CLIENT_ID).',
      });
      return;
    }

    const allowedOrigins = resolveAllowedOrigins(process.env, env);
    const requestOrigin = resolveRequestOrigin(req);
    const candidateOrigin = typeof req.query.origin === 'string' ? req.query.origin : undefined;
    const redirectUri = resolveGoogleRedirectUri({
      explicitRedirectUri: env.googleRedirectUri,
      appUrlEnv: process.env.APP_URL,
      fallbackAppUrl: env.appUrl,
      requestOrigin,
      allowDevOrigins: env.allowDevOrigins,
    });
    const oauthContext = resolveStrictGoogleOAuthContext({
      candidateOrigin,
      requestOrigin,
      redirectUri,
      allowedOrigins,
      allowDevOrigins: env.allowDevOrigins,
    });

    if (!oauthContext) {
      res.status(403).json({
        error: 'OAUTH_ORIGIN_MISMATCH',
        message:
          'A autenticação com Google só está autorizada a partir do domínio oficial configurado para este ambiente.',
      });
      return;
    }

    try {
      const prisma = getPrismaClient();
      const jwtSecret = await resolveJwtSecret(prisma);
      const rememberMe = req.query.rememberMe === 'true';

      const { state, nonce } = createSignedGoogleOAuthState(
        { rememberMe, openerOrigin: oauthContext.openerOrigin },
        jwtSecret,
      );
      const url = buildGoogleAuthorizationUrl({
        clientId: env.googleClientId,
        redirectUri,
        state,
        nonce,
      });

      res.status(200).json({ url });
    } catch {
      res.status(503).json({
        error: 'GOOGLE_OAUTH_INIT_FAILED',
        message: 'Não foi possível preparar o acesso com Google neste momento.',
      });
    }
  });

  const handleGoogleCallback = (req: Request, res: Response) => {
    const env = parseServerEnv(process.env);
    const requestOrigin = resolveRequestOrigin(req);
    const allowedOrigins = resolveAllowedOrigins(process.env, env);

    if (
      requestOrigin &&
      !isTrustedGoogleOrigin(requestOrigin, allowedOrigins, env.allowDevOrigins)
    ) {
      res.status(403).json({
        error: 'OAUTH_CALLBACK_ORIGIN_FORBIDDEN',
        message: 'Callback OAuth recusado para domínio não autorizado.',
      });
      return;
    }

    const { html, cspHeader } = renderGoogleFragmentBridgeHtml({
      fallbackOrigin: allowedOrigins[0] || env.appUrl,
      allowedOrigins,
      allowDevOrigins: env.allowDevOrigins,
    });

    res.setHeader('Content-Security-Policy', cspHeader);
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.status(200).send(html);
  };

  router.get('/google/callback', authLimiter, handleGoogleCallback);
  router.get('/google/callback/', authLimiter, handleGoogleCallback);

  router.post(
    '/google/verify',
    authLimiter,
    requireDatabaseConfigured,
    async (req: Request, res: Response) => {
      const env = parseServerEnv(process.env);
      if (!env.googleAuthConfigured || !env.googleClientId) {
        res.status(503).json({
          error: 'GOOGLE_OAUTH_UNCONFIGURED',
          message: 'O login com Google não está configurado no servidor (falta GOOGLE_CLIENT_ID).',
        });
        return;
      }

      const parsed = googleIdTokenVerifySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Dados de verificação Google inválidos.',
        });
        return;
      }

      try {
        const prisma = getPrismaClient();
        await ensureAuthSchemaOnce(prisma);
        const jwtSecret = await resolveJwtSecret(prisma);

        const statePayload = verifyGoogleOAuthState(parsed.data.state, jwtSecret);
        const allowedOrigins = resolveAllowedOrigins(process.env, env);
        if (
          !statePayload ||
          !isTrustedGoogleOrigin(statePayload.openerOrigin, allowedOrigins, env.allowDevOrigins)
        ) {
          res.status(401).json({
            error: 'INVALID_OAUTH_STATE',
            message: 'Sessão de autenticação Google expirada ou inválida. Tente novamente.',
          });
          return;
        }

        const claims = await verifyGoogleIdToken(parsed.data.idToken, {
          expectedClientId: env.googleClientId,
          expectedNonce: statePayload.nonce,
        });

        if (!claims) {
          res.status(401).json({
            error: 'INVALID_GOOGLE_TOKEN',
            message: 'Não foi possível validar a identidade da sua conta Google.',
          });
          return;
        }

        const nonceConsumed = await consumeOneTimeNoncePersisted(
          `oauth-nonce:${statePayload.nonce}`,
          statePayload.exp,
          prisma,
        );
        if (!nonceConsumed) {
          res.status(401).json({
            error: 'INVALID_OAUTH_STATE',
            message: 'Sessão de autenticação Google já utilizada ou expirada. Tente novamente.',
          });
          return;
        }

        const googleSub = claims.sub.trim();
        const normalizedEmail = claims.email.trim().toLowerCase();
        const displayNameRaw =
          claims.name?.trim() || normalizedEmail.split('@')[0] || 'Utilizador FlowMenu';
        const displayName =
          displayNameRaw.length >= 2 ? displayNameRaw.slice(0, 120) : 'Utilizador FlowMenu';

        const existingUser = await prisma.user.findFirst({
          where: {
            OR: [{ googleId: googleSub }, { email: normalizedEmail }],
          },
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            passwordHash: true,
            googleId: true,
            authProvider: true,
            pinHash: true,
            onboardingCompleted: true,
            globalRole: true,
            isActive: true,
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
        });

        let finalUser: AuthUser;

        if (existingUser) {
          if (!existingUser.isActive) {
            res.status(403).json({
              error: 'ACCOUNT_DISABLED',
              message: 'Esta conta encontra-se desactivada. Contacte a FlowBusiness.',
            });
            return;
          }

          const nextProvider: AuthProviderType = existingUser.passwordHash
            ? 'HYBRID'
            : normalizeProvider(existingUser.authProvider) === 'LOCAL'
              ? 'GOOGLE'
              : normalizeProvider(existingUser.authProvider);

          if (existingUser.googleId !== googleSub || existingUser.authProvider !== nextProvider) {
            const updated = await prisma.user.update({
              where: { id: existingUser.id },
              data: {
                googleId: googleSub,
                authProvider: nextProvider,
              },
              select: {
                id: true,
                name: true,
                email: true,
                phone: true,
                globalRole: true,
                authProvider: true,
                pinHash: true,
                onboardingCompleted: true,
              },
            });
            finalUser = toAuthUserDto({ ...updated, memberships: existingUser.memberships });
          } else {
            finalUser = toAuthUserDto(existingUser);
          }
        } else {
          const created = await prisma.user.create({
            data: {
              name: displayName,
              email: normalizedEmail,
              passwordHash: null,
              googleId: googleSub,
              authProvider: 'GOOGLE',
              onboardingCompleted: false,
              globalRole: 'USER',
            },
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
              globalRole: true,
              authProvider: true,
              pinHash: true,
              onboardingCompleted: true,
            },
          });
          finalUser = toAuthUserDto({ ...created, memberships: [] });
        }

        const accessToken = signAccessToken(
          { userId: finalUser.id, email: finalUser.email, role: finalUser.globalRole },
          jwtSecret,
        );

        if (statePayload.rememberMe) {
          const persisted = await createPersistedUserSession(prisma, finalUser.id);
          setPersistentSessionCookie(req, res, persisted.rawToken, env.appUrl);
        }

        res.status(200).json({
          token: accessToken,
          user: finalUser,
        });
      } catch (error: unknown) {
        logServerError('auth_google_verify', error);
        res.status(503).json({
          error: 'GOOGLE_VERIFY_FAILED',
          message: 'Erro ao validar a autenticação Google no servidor.',
        });
      }
    },
  );

  router.post(
    '/complete-onboarding',
    authMiddleware,
    pinSetupLimiter,
    requireDb,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = completeGoogleOnboardingSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Dados de configuração inválidos.',
        });
        return;
      }

      const auth = req.auth!;
      try {
        const prisma = getPrisma();
        await ensureAuthSchemaOnce(prisma);

        const pinHash = await hashPassword(parsed.data.pin);
        const cleanPhone = parsed.data.phone.trim();
        const cleanName = parsed.data.name.trim();
        const restaurantName = parsed.data.restaurantName?.trim() || '';
        const cleanCity = parsed.data.city?.trim() || 'Luanda';
        const cleanNeighborhood = parsed.data.neighborhood?.trim() || null;

        const completedOutcome = await prisma.$transaction(async (tx) => {
          const current = await tx.user.findUnique({
            where: { id: auth.userId },
            select: {
              id: true,
              onboardingCompleted: true,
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
          });

          if (!current) {
            return { error: 'USER_NOT_FOUND' as const };
          }

          if (current.onboardingCompleted) {
            return { error: 'ALREADY_ONBOARDED' as const };
          }

          const updatedUser = await tx.user.update({
            where: { id: auth.userId },
            data: {
              name: cleanName,
              phone: cleanPhone,
              pinHash,
              onboardingCompleted: true,
            },
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
              globalRole: true,
              authProvider: true,
              pinHash: true,
              onboardingCompleted: true,
            },
          });

          if (
            parsed.data.accountType === 'restaurant' &&
            restaurantName &&
            current.memberships.length === 0
          ) {
            const baseSlug = slugifyRestaurantName(restaurantName) || 'restaurante';
            let candidateSlug = baseSlug;
            const slugMatch = await tx.restaurant.findUnique({
              where: { slug: candidateSlug },
              select: { id: true },
            });
            if (slugMatch) {
              candidateSlug = `${baseSlug}-${randomBytes(2).toString('hex')}`;
            }

            const proPlanSpec = getCommercialPlanSpec('PRO');
            const trialNow = new Date();
            const trialExpiresAt = new Date(
              trialNow.getTime() + FREE_TRIAL_DAYS * 24 * 60 * 60 * 1000,
            );
            trialExpiresAt.setUTCHours(23, 59, 59, 999);

            const restaurant = await tx.restaurant.create({
              data: {
                name: restaurantName,
                slug: candidateSlug,
                status: 'ACTIVE',
                menus: {
                  create: { title: 'Cardápio Principal', isPublished: false },
                },
                theme: { create: {} },
                settings: {
                  create: {
                    city: cleanCity,
                    neighborhood: cleanNeighborhood,
                    phone: cleanPhone,
                    whatsappNumber: cleanPhone,
                  },
                },
                subscriptions: {
                  create: {
                    plan: 'PRO',
                    status: 'ACTIVE',
                    billingCycle: 'MONTHLY',
                    setupFeeKz: '0.00',
                    monthlyFeeKz: proPlanSpec.monthlyFeeKz.toFixed(2),
                    startsAt: trialNow,
                    expiresAt: trialExpiresAt,
                    notes: `Teste piloto gratuito de ${FREE_TRIAL_DAYS} dias (Plano Pro · 0 Kz implantação)`,
                  },
                },
              },
              select: { id: true },
            });

            await tx.membership.create({
              data: {
                userId: auth.userId,
                restaurantId: restaurant.id,
                role: 'RESTAURANT_ADMIN',
                canManageOrders: true,
                canManageAvailability: true,
              },
            });
          }

          const memberships = await tx.membership.findMany({
            where: { userId: auth.userId },
            select: {
              id: true,
              restaurantId: true,
              role: true,
              canManageOrders: true,
              canManageAvailability: true,
              restaurant: {
                select: {
                  id: true,
                  name: true,
                  slug: true,
                  status: true,
                },
              },
            },
          });

          return { user: toAuthUserDto({ ...updatedUser, memberships }) };
        });

        if ('error' in completedOutcome) {
          if (completedOutcome.error === 'USER_NOT_FOUND') {
            res.status(404).json({
              error: 'USER_NOT_FOUND',
              message: 'Conta de utilizador não encontrada.',
            });
            return;
          }
          res.status(409).json({
            error: 'ALREADY_ONBOARDED',
            message: 'Esta conta já concluiu a configuração inicial.',
          });
          return;
        }

        res.status(200).json({ user: completedOutcome.user });
      } catch (error: unknown) {
        logServerError('auth_complete_onboarding', error);
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Não foi possível guardar os dados da conta no PostgreSQL.',
        });
      }
    },
  );

  router.post(
    '/verify-pin',
    requireAuth,
    pinVerifyLimiter,
    requireDatabaseConfigured,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = verifyPinSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'PIN inválido.',
        });
        return;
      }

      const auth = req.auth!;
      if (!(await pinBruteForceGuard.check(req, res, auth.userId))) {
        return;
      }

      try {
        const prisma = getPrismaClient();
        await ensureAuthSchemaOnce(prisma);

        const user = await prisma.user.findUnique({
          where: { id: auth.userId },
          select: {
            id: true,
            pinHash: true,
            isActive: true,
          },
        });

        if (!user || !user.isActive) {
          res.status(403).json({
            error: 'ACCOUNT_DISABLED',
            message: 'Esta conta encontra-se desactivada.',
          });
          return;
        }

        if (!user.pinHash) {
          res.status(400).json({
            error: 'PIN_NOT_CONFIGURED',
            message: 'Esta conta ainda não tem um PIN de segurança configurado.',
          });
          return;
        }

        const isValid = await verifyPassword(parsed.data.pin, user.pinHash);
        if (!isValid) {
          const failureStatus = await pinBruteForceGuard.recordFailure(req, auth.userId);
          if (failureStatus.locked) {
            pinBruteForceGuard.sendLockoutResponse(res, failureStatus.retryAfterSec);
            return;
          }
          res.setHeader('X-RateLimit-Remaining', String(failureStatus.remainingAttempts));
          res.status(401).json({
            error: 'INVALID_PIN',
            message:
              failureStatus.remainingAttempts === 1
                ? 'PIN de segurança incorrecto. Resta 1 tentativa antes do bloqueio temporário.'
                : `PIN de segurança incorrecto. Restam ${failureStatus.remainingAttempts} tentativas antes do bloqueio temporário.`,
          });
          return;
        }

        await pinBruteForceGuard.recordSuccess(req, auth.userId);
        res.status(200).json({ verified: true });
      } catch (error: unknown) {
        logServerError('auth_verify_pin', error);
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Não foi possível validar o PIN de segurança neste momento.',
        });
      }
    },
  );

  router.get('/me', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    try {
      const prisma = getPrismaClient();
      const memberships = await prisma.membership.findMany({
        where: { userId: auth.userId },
        select: {
          id: true,
          restaurantId: true,
          role: true,
          canManageOrders: true,
          canManageAvailability: true,
          restaurant: {
            select: {
              id: true,
              name: true,
              slug: true,
              status: true,
            },
          },
        },
      });

      res.status(200).json({
        user: {
          id: auth.userId,
          name: auth.name,
          email: auth.email,
          phone: auth.phone,
          globalRole: auth.globalRole,
          authProvider: auth.authProvider,
          onboardingCompleted: auth.onboardingCompleted,
          hasPin: auth.hasPin,
          memberships,
        },
      });
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao consultar perfil do utilizador.',
      });
    }
  });

  router.post(
    '/forgot-password',
    forgotPasswordLimiter,
    requireDatabaseConfigured,
    async (req: Request, res: Response) => {
      const parsed = forgotPasswordSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Introduza um email válido.',
        });
        return;
      }

      const genericSuccessMessage =
        'Se o email estiver associado a uma conta activa, enviámos as instruções de recuperação.';

      try {
        const env = parseServerEnv(process.env);
        const prisma = getPrismaClient();
        await ensureAuthSchemaOnce(prisma);

        const user = await prisma.user.findUnique({
          where: { email: parsed.data.email },
          select: {
            id: true,
            name: true,
            email: true,
            isActive: true,
          },
        });

        if (user && user.isActive) {
          const rawToken = randomBytes(32).toString('hex');
          const tokenHash = createHash('sha256').update(rawToken).digest('hex');
          const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

          await prisma.$transaction(async (tx) => {
            await tx.passwordResetToken.deleteMany({
              where: {
                userId: user.id,
                usedAt: null,
              },
            });
            await tx.passwordResetToken.create({
              data: {
                userId: user.id,
                tokenHash,
                expiresAt,
              },
            });
          });

          await recordAuditLog(prisma, {
            actorUserId: user.id,
            actorEmail: user.email,
            action: 'PASSWORD_RESET_REQUESTED',
            entityType: 'USER',
            entityId: user.id,
          });

          const resendKey = process.env.RESEND_API_KEY?.trim();
          const emailFrom = process.env.EMAIL_FROM?.trim();
          if (resendKey && emailFrom) {
            const resetUrl = `${env.appUrl.replace(/\/+$/, '')}/entrar?modo=recuperar&token=${encodeURIComponent(rawToken)}`;
            const safeName = user.name
              .replace(/&/g, '&amp;')
              .replace(/</g, '&lt;')
              .replace(/>/g, '&gt;')
              .replace(/"/g, '&quot;')
              .replace(/'/g, '&#39;');
            try {
              const mailRes = await fetch('https://api.resend.com/emails', {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${resendKey}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  from: emailFrom,
                  to: [user.email],
                  subject: 'Recuperação de palavra-passe — FlowMenu',
                  html: `
                    <div style="font-family:sans-serif;max-width:520px;margin:0 auto;color:#0F172A">
                      <h2 style="color:#0B3B2B">Recuperar acesso ao FlowMenu</h2>
                      <p>Olá ${safeName},</p>
                      <p>Recebemos um pedido para redefinir a palavra-passe da sua conta FlowMenu. Este link expira em 30 minutos.</p>
                      <p style="margin:24px 0">
                        <a href="${resetUrl}" style="background:#0B3B2B;color:#FFFFFF;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:bold">
                          Definir nova palavra-passe
                        </a>
                      </p>
                      <p style="font-size:12px;color:#64748B">Se não solicitou esta alteração, pode ignorar esta mensagem com segurança.</p>
                    </div>
                  `,
                }),
                signal: AbortSignal.timeout(8000),
              });
              if (!mailRes.ok) {
                logServerWarn('forgot_password_email', new Error(`HTTP ${mailRes.status}`));
              }
            } catch (mailError: unknown) {
              logServerWarn('forgot_password_email', mailError);
            }
          }
        }

        res.status(200).json({
          requested: true,
          message: genericSuccessMessage,
        });
      } catch (error: unknown) {
        logServerError('auth_forgot_password', error);
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Não foi possível processar o pedido de recuperação neste momento.',
        });
      }
    },
  );

  router.post(
    '/reset-password',
    passwordRouteLimiter,
    requireDatabaseConfigured,
    async (req: Request, res: Response) => {
      const parsed = resetPasswordSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Dados de recuperação inválidos.',
        });
        return;
      }

      const tokenHash = createHash('sha256').update(parsed.data.token).digest('hex');

      try {
        const prisma = getPrismaClient();
        await ensureAuthSchemaOnce(prisma);

        const now = new Date();
        const passwordHash = await hashPassword(parsed.data.password);

        const outcome = await prisma.$transaction(async (tx) => {
          const tokenRecord = await tx.passwordResetToken.findUnique({
            where: { tokenHash },
            select: {
              id: true,
              userId: true,
              usedAt: true,
              expiresAt: true,
              user: {
                select: {
                  id: true,
                  email: true,
                  authProvider: true,
                  isActive: true,
                },
              },
            },
          });

          if (
            !tokenRecord ||
            tokenRecord.usedAt !== null ||
            tokenRecord.expiresAt <= now ||
            !tokenRecord.user.isActive
          ) {
            return { error: 'INVALID_OR_EXPIRED_TOKEN' as const };
          }

          const claimed = await tx.passwordResetToken.updateMany({
            where: {
              id: tokenRecord.id,
              usedAt: null,
              expiresAt: { gt: now },
            },
            data: { usedAt: now },
          });
          if (claimed.count === 0) {
            return { error: 'INVALID_OR_EXPIRED_TOKEN' as const };
          }

          await tx.user.update({
            where: { id: tokenRecord.userId },
            data: {
              passwordHash,
              sessionsRevokedAt: now,
              authProvider:
                tokenRecord.user.authProvider === 'GOOGLE'
                  ? 'HYBRID'
                  : tokenRecord.user.authProvider,
            },
          });

          await tx.userSession.updateMany({
            where: { userId: tokenRecord.userId, revokedAt: null },
            data: { revokedAt: now },
          });

          return {
            ok: true as const,
            userId: tokenRecord.userId,
            email: tokenRecord.user.email,
          };
        });

        if ('error' in outcome) {
          res.status(400).json({
            error: 'INVALID_OR_EXPIRED_TOKEN',
            message: 'O código ou link de recuperação é inválido ou já expirou. Solicite um novo.',
          });
          return;
        }

        await recordAuditLog(prisma, {
          actorUserId: outcome.userId,
          actorEmail: outcome.email,
          action: 'PASSWORD_RESET_COMPLETED',
          entityType: 'USER',
          entityId: outcome.userId,
        });

        res.status(200).json({
          reset: true,
          message: 'Palavra-passe actualizada com sucesso. Já pode iniciar sessão.',
        });
      } catch (error: unknown) {
        logServerError('auth_reset_password', error);
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Não foi possível redefinir a palavra-passe neste momento.',
        });
      }
    },
  );

  return router;
}
