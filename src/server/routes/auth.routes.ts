import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import type { Request, Response } from 'express';
import { parseServerEnv, resolveJwtSecret } from '../config/env.ts';
import { getPrismaClient } from '../db/prisma.ts';
import {
  extractBearerToken,
  requireAuth,
  requireDatabaseConfigured,
} from '../middleware/auth.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import { revokeTokenPersisted, signAccessToken, verifyAccessToken } from '../security/jwt.ts';
import { hashPassword, verifyPassword } from '../security/password.ts';
import { createRateLimiter } from '../security/rateLimit.ts';
import { FREE_TRIAL_DAYS, getCommercialPlanSpec } from '../../shared/health.ts';
import {
  bootstrapSuperAdminSchema,
  loginSchema,
  registerSchema,
  slugifyRestaurantName,
} from '../../shared/validation.ts';

const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 25,
  message: 'Demasiadas tentativas de autenticação. Aguarde alguns minutos.',
});

export function createAuthRouter(): Router {
  const router = Router();

  router.get('/bootstrap-status', async (_req: Request, res: Response) => {
    const env = parseServerEnv(process.env);
    if (!env.databaseConfigured) {
      res.status(200).json({
        databaseConfigured: false,
        hasSuperAdmin: false,
        canBootstrapSuperAdmin: false,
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
      });
    } catch {
      res.status(200).json({
        databaseConfigured: true,
        hasSuperAdmin: false,
        canBootstrapSuperAdmin: false,
        schemaPending: true,
      });
    }
  });

  router.post(
    '/bootstrap-super-admin',
    authLimiter,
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

      try {
        const prisma = getPrismaClient();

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

            const passwordOk = await verifyPassword(parsed.data.password, existingUser.passwordHash);
            if (!passwordOk) {
              return { error: 'INVALID_EXISTING_PASSWORD' as const };
            }

            const promoted = await tx.user.update({
              where: { id: existingUser.id },
              data: { globalRole: 'SUPER_ADMIN' },
              select: {
                id: true,
                name: true,
                email: true,
                phone: true,
                globalRole: true,
                createdAt: true,
              },
            });

            return {
              status: 200 as const,
              user: {
                ...promoted,
                memberships: existingUser.memberships,
              },
            };
          }

          const passwordHash = await hashPassword(parsed.data.password);
          const createdUser = await tx.user.create({
            data: {
              name: parsed.data.name,
              email: parsed.data.email,
              passwordHash,
              globalRole: 'SUPER_ADMIN',
            },
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
              globalRole: true,
              createdAt: true,
            },
          });

          return {
            status: 201 as const,
            user: {
              ...createdUser,
              memberships: [],
            },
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
          res.status(401).json({
            error: 'INVALID_CREDENTIALS',
            message:
              'Já existe uma conta com este email. Introduza a mesma palavra-passe dessa conta para a activar como Super Admin, ou utilize outro email.',
          });
          return;
        }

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
        console.error('[FlowMenu Bootstrap] Erro:', error instanceof Error ? error.message : 'ERROR');
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Não foi possível criar o Super Admin. Confirme se as tabelas Prisma já foram aplicadas.',
        });
      }
    },
  );

  router.post(
    '/register',
    authLimiter,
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
        const prisma = getPrismaClient();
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
              globalRole: 'USER',
            },
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
              globalRole: true,
              createdAt: true,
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
              settings: { create: { city: 'Luanda' } },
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

        res.status(201).json({
          token,
          user: {
            ...result.user,
            memberships: result.memberships,
          },
        });
      } catch (error: unknown) {
        console.error('[FlowMenu Register] Erro:', error instanceof Error ? error.message : 'ERROR');
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao registar conta na base de dados PostgreSQL.',
        });
      }
    },
  );

  router.post(
    '/login',
    authLimiter,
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

      try {
        const prisma = getPrismaClient();
        const user = await prisma.user.findUnique({
          where: { email: parsed.data.email },
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            passwordHash: true,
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

        if (!user || !(await verifyPassword(parsed.data.password, user.passwordHash))) {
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

        const jwtSecret = await resolveJwtSecret(prisma);
        const token = signAccessToken(
          { userId: user.id, email: user.email, role: user.globalRole },
          jwtSecret,
        );

        res.status(200).json({
          token,
          user: {
            id: user.id,
            name: user.name,
            email: user.email,
            phone: user.phone,
            globalRole: user.globalRole,
            memberships: user.memberships,
          },
        });
      } catch (error: unknown) {
        console.error('[FlowMenu Login] Erro:', error instanceof Error ? error.message : 'ERROR');
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Não foi possível validar as credenciais no PostgreSQL.',
        });
      }
    },
  );

  router.post('/logout', async (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (token) {
      try {
        const env = parseServerEnv(process.env);
        const prisma = env.databaseConfigured ? getPrismaClient() : undefined;
        const jwtSecret = await resolveJwtSecret(prisma);
        const decoded = verifyAccessToken(token, jwtSecret);
        if (decoded) {
          await revokeTokenPersisted(decoded.jti, decoded.exp, prisma);
        }
      } catch {
        // Ignore DB error on logout cleanup
      }
    }
    res.status(200).json({ loggedOut: true });
  });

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
