import { Router } from 'express';
import type { Response } from 'express';
import { getPrismaClient } from '../db/prisma.ts';
import { requireAuth } from '../middleware/auth.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import {
  requirePlanFeature,
  requireRestaurantPlanContext,
} from '../middleware/planGate.ts';
import { logServerError } from '../security/logger.ts';
import { buildPlanUpgradeErrorBody } from '../services/subscriptionEnforcement.ts';
import { DEFAULT_THEME_VALUES } from '../../shared/planFeatures.ts';
import { updateThemeSchema } from '../../shared/validation.ts';

export function createThemesRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    requireRestaurantPlanContext({
      source: 'query',
      allowedRoles: ['RESTAURANT_ADMIN', 'STAFF'],
      accessDeniedMessage: 'Sem permissão para consultar o tema deste estabelecimento.',
    }),
    async (req: AuthenticatedRequest, res: Response) => {
      const restaurantId = req.restaurantBilling!.restaurantId;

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
      } catch (error: unknown) {
        logServerError('themes_get', error, { requestId: res.locals.requestId });
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao carregar tema do restaurante.',
        });
      }
    },
  );

  router.put(
    '/:restaurantId',
    requireRestaurantPlanContext({
      source: 'params',
      paramName: 'restaurantId',
      allowedRoles: ['RESTAURANT_ADMIN'],
      requireActiveBilling: true,
      accessDeniedMessage:
        'Apenas administradores podem personalizar a aparência do cardápio.',
    }),
    requirePlanFeature('themeBasicColors'),
    async (req: AuthenticatedRequest, res: Response) => {
      const billing = req.restaurantBilling!;
      const restaurantId = billing.restaurantId;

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
        const existingTheme = await prisma.theme.findUnique({
          where: { restaurantId },
          select: {
            primaryColor: true,
            accentColor: true,
            surfaceColor: true,
            fontPreset: true,
            showCoverImage: true,
          },
        });
        const baseTheme = existingTheme ?? DEFAULT_THEME_VALUES;

        const advancedChanged =
          (data.surfaceColor !== undefined && data.surfaceColor !== baseTheme.surfaceColor) ||
          (data.fontPreset !== undefined && data.fontPreset !== baseTheme.fontPreset) ||
          (data.showCoverImage !== undefined && data.showCoverImage !== baseTheme.showCoverImage);

        if (advancedChanged && !billing.entitlements.themeAdvanced) {
          res
            .status(403)
            .json(buildPlanUpgradeErrorBody('themeAdvanced', billing.effectivePlan));
          return;
        }

        const theme = await prisma.theme.upsert({
          where: { restaurantId },
          create: {
            restaurantId,
            primaryColor: data.primaryColor ?? DEFAULT_THEME_VALUES.primaryColor,
            accentColor: data.accentColor ?? DEFAULT_THEME_VALUES.accentColor,
            surfaceColor: data.surfaceColor ?? DEFAULT_THEME_VALUES.surfaceColor,
            fontPreset: data.fontPreset ?? DEFAULT_THEME_VALUES.fontPreset,
            showCoverImage: data.showCoverImage ?? DEFAULT_THEME_VALUES.showCoverImage,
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
      } catch (error: unknown) {
        logServerError('themes_update', error, { requestId: res.locals.requestId });
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao guardar tema do restaurante.',
        });
      }
    },
  );

  return router;
}
