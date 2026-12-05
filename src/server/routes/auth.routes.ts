import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import type { Request, Response } from 'express';
import { parseServerEnv, resolveJwtSecret } from '../config/env.ts';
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
  isAllowedOpenerOrigin,
  renderGoogleFragmentBridgeHtml,
  resolveGoogleRedirectUri,
  verifyGoogleIdToken,
  verifyGoogleOAuthState,
} from '../security/googleOAuth.ts';
import {
  consumeOneTimeNoncePersisted,
  revokeTokenPersisted,
  signAccessToken,
  verifyAccessToken,
} from '../security/jwt.ts';
import { logServerError } from '../security/logger.ts';
import { hashPassword, verifyPassword } from '../security/password.ts';
import { createBruteForceGuard, createRateLimiter, getClientIp } from '../security/rateLimit.ts';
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
import { DEMO_ACCOUNT_EMAILS } from '../../shared/demoAccounts.ts';
import { FREE_TRIAL_DAYS, getCommercialPlanSpec } from '../../shared/health.ts';
import {
  bootstrapSuperAdminSchema,
  completeGoogleOnboardingSchema,
  demoLoginSchema,
  googleIdTokenVerifySchema,
  loginSchema,
  registerSchema,
  slugifyRestaurantName,
  verifyPinSchema,
} from '../../shared/validation.ts';
import type { AuthProviderType, AuthUser } from '../../types/auth.ts';

const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 35,
  keyPrefix: 'auth_oauth',
  message: 'Demasiadas tentativas de autenticação. Aguarde alguns minutos.',
});

const passwordRouteLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 25,
  keyPrefix: 'auth_login_ip',
  message: 'Demasiadas tentativas de início de sessão a partir deste dispositivo. Aguarde alguns minutos.',
});

const demoLoginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 45,
  keyPrefix: 'auth_demo_login',
  message: 'Demasiados acessos rápidos de demonstração. Aguarde alguns minutos.',
});

const registerLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 15,
  keyPrefix: 'auth_register',
  message: 'Demasiados pedidos de criação de conta num curto período. Aguarde alguns minutos.',
});

const bootstrapLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 10,
  keyPrefix: 'auth_bootstrap',
  message: 'Demasiadas tentativas de activação de Super Admin. Aguarde alguns minutos.',
});

const pinSetupLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 10,
  keyPrefix: 'auth_pin_setup',
  keyGenerator: (req) => {
    const userId = (req as AuthenticatedRequest).auth?.userId ?? 'anon';
    return `${userId}:${getClientIp(req)}`;
  },
  message: 'Demasiadas tentativas de configuração de conta/PIN. Aguarde alguns minutos.',
});

const pinVerifyLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 12,
  keyPrefix: 'auth_pin_verify',
  keyGenerator: (req) => {
    const userId = (req as AuthenticatedRequest).auth?.userId ?? 'anon';
    return `${userId}:${getClientIp(req)}`;
  },
  message: 'Demasiadas tentativas de validação do PIN. Aguarde alguns minutos.',
});

const passwordBruteForceGuard = createBruteForceGuard({
  windowMs: 15 * 60 * 1000,
  blockDurationMs: 15 * 60 * 1000,
  maxFailuresPerTarget: 5,
  maxFailuresPerIp: 15,
  keyPrefix: 'pwd_bruteforce',
  lockoutMessagePrefix: 'Demasiadas tentativas falhadas de palavra-passe.',
});

const pinBruteForceGuard = createBruteForceGuard({
  windowMs: 15 * 60 * 1000,
  blockDurationMs: 15 * 60 * 1000,
  maxFailuresPerTarget: 5,
  maxFailuresPerIp: 10,
  keyPrefix: 'pin_bruteforce',
  lockoutMessagePrefix: 'Demasiadas tentativas falhadas de PIN de segurança.',
});

const refreshLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 60,
  keyPrefix: 'auth_refresh',
  message: 'Demasiados pedidos de renovação de sessão. Aguarde alguns instantes.',
});

function getAllowedOriginsList(corsOrigin: string, appUrl: string): string[] {
  const vercelHosts = [
    process.env.VERCEL_URL,
    process.env.VERCEL_BRANCH_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
  ]
    .map((host) => host?.trim())
    .filter((host): host is string => Boolean(host))
    .map((host) => (host.startsWith('http') ? host : `https://${host}`));

  return Array.from(
    new Set([
      appUrl,
      ...corsOrigin
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
      ...vercelHosts,
    ]),
  );
}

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

export function createAuthRouter(): Router {
  const router = Router();

  router.get('/bootstrap-status', async (_req: Request, res: Response) => {
    const env = parseServerEnv(process.env);
    if (!env.databaseConfigured) {
      res.status(200).json({
        databaseConfigured: false,
        hasSuperAdmin: false,
        canBootstrapSuperAdmin: false,
        googleAuthEnabled: env.googleAuthConfigured,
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
      });
    } catch {
      res.status(200).json({
        databaseConfigured: true,
        hasSuperAdmin: false,
        canBootstrapSuperAdmin: false,
        googleAuthEnabled: env.googleAuthConfigured,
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

      if (!passwordBruteForceGuard.check(req, res, parsed.data.email)) {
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
          const failureStatus = passwordBruteForceGuard.recordFailure(req, parsed.data.email);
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

        passwordBruteForceGuard.recordSuccess(req, parsed.data.email);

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

      if (!passwordBruteForceGuard.check(req, res, parsed.data.email)) {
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
          const failureStatus = passwordBruteForceGuard.recordFailure(req, parsed.data.email);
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

        passwordBruteForceGuard.recordSuccess(req, parsed.data.email);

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
        const env = parseServerEnv(process.env);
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
    const allowedOrigins = getAllowedOriginsList(env.corsOrigin, env.appUrl);

    if (!verifyCookieCsrf(req, allowedOrigins)) {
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
      if (
        !session ||
        session.revokedAt !== null ||
        session.expiresAt <= now ||
        !session.user ||
        !session.user.isActive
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
    const allowedOrigins = getAllowedOriginsList(env.corsOrigin, env.appUrl);
    if (rawSessionToken && verifyCookieCsrf(req, allowedOrigins)) {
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

    const allowedOrigins = getAllowedOriginsList(env.corsOrigin, env.appUrl);
    const requestOrigin = resolveRequestOrigin(req);
    const candidateOrigin = typeof req.query.origin === 'string' ? req.query.origin : undefined;
    const openerOrigin = isAllowedOpenerOrigin({
      candidateOrigin,
      requestOrigin,
      allowedOrigins,
    });

    if (!openerOrigin) {
      res.status(400).json({
        error: 'INVALID_ORIGIN',
        message: 'Origem inválida para autenticação com Google.',
      });
      return;
    }

    try {
      const prisma = getPrismaClient();
      const jwtSecret = await resolveJwtSecret(prisma);
      const rememberMe = req.query.rememberMe === 'true';
      const redirectUri = resolveGoogleRedirectUri({
        appUrlEnv: process.env.APP_URL,
        fallbackAppUrl: env.appUrl,
        requestOrigin,
      });

      const { state, nonce } = createSignedGoogleOAuthState(
        { rememberMe, openerOrigin },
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
    const allowedOrigins = getAllowedOriginsList(env.corsOrigin, env.appUrl);
    const { html, cspHeader } = renderGoogleFragmentBridgeHtml({
      fallbackOrigin: requestOrigin || env.appUrl,
      allowedOrigins,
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
        if (!statePayload) {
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
    requireAuth,
    pinSetupLimiter,
    requireDatabaseConfigured,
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
        const prisma = getPrismaClient();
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

          if (parsed.data.accountType === 'restaurant' && restaurantName) {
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
      if (!pinBruteForceGuard.check(req, res, auth.userId)) {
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
          const failureStatus = pinBruteForceGuard.recordFailure(req, auth.userId);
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

        pinBruteForceGuard.recordSuccess(req, auth.userId);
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

  return router;
}
