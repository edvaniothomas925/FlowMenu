import { Router } from 'express';
import type { Response } from 'express';
import { getPrismaClient } from '../db/prisma.ts';
import { getAuthorizedRestaurantMembership, requireAuth } from '../middleware/auth.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import { checkRestaurantBillingAccess } from '../services/subscriptionEnforcement.ts';
import { updateThemeSchema, uuidParamSchema } from '../../shared/validation.ts';

export function createThemesRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/', async (req: AuthenticatedRequest, res: Response) => {
    const restaurantIdCheck = uuidParamSchema.safeParse(req.query.restaurantId);
    if (!restaurantIdCheck.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'Parâmetro restaurantId inválido ou em falta.',
      });
      return;
    }

    const restaurantId = restaurantIdCheck.data;
    const access = getAuthorizedRestaurantMembership(req.auth!, restaurantId, [
      'RESTAURANT_ADMIN',
      'STAFF',
    ]);
    if (!access.allowed) {
      res.status(403).json({
        error: 'TENANT_ACCESS_DENIED',
        message: 'Sem permissão para consultar o tema deste estabelecimento.',
      });
      return;
    }

    try {
      const prisma = getPrismaClient();
      const theme = await prisma.theme.upsert({
        where: { restaurantId },
        update: {},
        create: { restaurantId },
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
      });

      res.status(200).json({ theme });
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao carregar tema do restaurante.',
      });
    }
  });

  router.put('/:restaurantId', async (req: AuthenticatedRequest, res: Response) => {
    const idCheck = uuidParamSchema.safeParse(req.params.restaurantId);
    if (!idCheck.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'ID do restaurante inválido.',
      });
      return;
    }

    const restaurantId = idCheck.data;
    const access = getAuthorizedRestaurantMembership(req.auth!, restaurantId, [
      'RESTAURANT_ADMIN',
    ]);
    if (!access.allowed) {
      res.status(403).json({
        error: 'TENANT_ACCESS_DENIED',
        message: 'Apenas administradores podem personalizar a aparência do cardápio.',
      });
      return;
    }

    const parsed = updateThemeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Configuração de tema inválida.',
      });
      return;
    }

    const data = parsed.data;

    try {
      const prisma = getPrismaClient();
      const billing = await checkRestaurantBillingAccess(prisma, restaurantId);
      if (!billing.allowed) {
        res.status(403).json({
          error: 'SUBSCRIPTION_SUSPENDED',
          message:
            billing.evaluation.message ??
            'Conta suspensa por falta de renovação da mensalidade.',
        });
        return;
      }
      const theme = await prisma.theme.upsert({
        where: { restaurantId },
        create: {
          restaurantId,
          primaryColor: data.primaryColor ?? '#0B3B2B',
          accentColor: data.accentColor ?? '#16A34A',
          surfaceColor: data.surfaceColor ?? '#FFFFFF',
          fontPreset: data.fontPreset ?? 'jakarta',
          showCoverImage: data.showCoverImage ?? true,
        },
        update: {
          ...(data.primaryColor !== undefined ? { primaryColor: data.primaryColor } : {}),
          ...(data.accentColor !== undefined ? { accentColor: data.accentColor } : {}),
          ...(data.surfaceColor !== undefined ? { surfaceColor: data.surfaceColor } : {}),
          ...(data.fontPreset !== undefined ? { fontPreset: data.fontPreset } : {}),
          ...(data.showCoverImage !== undefined ? { showCoverImage: data.showCoverImage } : {}),
        },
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
      });

      res.status(200).json({ theme });
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao guardar tema do restaurante.',
      });
    }
  });

  return router;
}
