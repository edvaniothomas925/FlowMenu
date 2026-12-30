import { Router } from 'express';
import type { NextFunction, Response } from 'express';
import { getPrismaClient } from '../db/prisma.ts';
import { requireAuth } from '../middleware/auth.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import {
  requireResourcePlanContext,
  requireRestaurantPlanContext,
} from '../middleware/planGate.ts';
import { logServerError } from '../security/logger.ts';
import { updateMenuSchema } from '../../shared/validation.ts';

type UpdateMenuPayload = ReturnType<typeof updateMenuSchema.parse>;

interface MenuRequest extends AuthenticatedRequest {
  validatedUpdateMenu?: UpdateMenuPayload;
}

function validateUpdateMenuBody(
  req: MenuRequest,
  res: Response,
  next: NextFunction,
): void {
  const parsed = updateMenuSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: parsed.error.issues[0]?.message ?? 'Dados de menu inválidos.',
    });
    return;
  }
  req.validatedUpdateMenu = parsed.data;
  next();
}

export function createMenusRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    requireRestaurantPlanContext({
      source: 'query',
      allowedRoles: ['RESTAURANT_ADMIN', 'STAFF'],
      requireActiveBilling: false,
      accessDeniedMessage: 'Sem permissão para consultar cardápios deste estabelecimento.',
    }),
    async (req: AuthenticatedRequest, res: Response) => {
      const restaurantId = req.restaurantBilling!.restaurantId;

      try {
        const prisma = getPrismaClient();
        const menus = await prisma.menu.findMany({
          where: { restaurantId },
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            restaurantId: true,
            title: true,
            isPublished: true,
            publishedAt: true,
            createdAt: true,
            updatedAt: true,
          },
        });
        res.status(200).json({ menus });
      } catch (error: unknown) {
        logServerError('menus_list', error, { requestId: res.locals.requestId });
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao carregar cardápios.',
        });
      }
    },
  );

  router.put(
    '/:id',
    validateUpdateMenuBody,
    requireResourcePlanContext({
      invalidIdMessage: 'ID de menu inválido.',
      notFoundMessage: 'Cardápio não encontrado.',
      resolveResource: (prisma, menuId) =>
        prisma.menu.findUnique({
          where: { id: menuId },
          select: { id: true, restaurantId: true, isPublished: true },
        }),
      allowedRoles: ['RESTAURANT_ADMIN'],
      requireActiveBilling: true,
      accessDeniedMessage: 'Apenas administradores podem publicar ou ocultar o cardápio.',
    }),
    async (req: MenuRequest, res: Response) => {
      const existing = req.resolvedResource as {
        id: string;
        restaurantId: string;
        isPublished: boolean;
      };
      const data = req.validatedUpdateMenu!;

      try {
        const prisma = getPrismaClient();
        const nextPublished = data.isPublished;
        const menu = await prisma.menu.update({
          where: { id: existing.id },
          data: {
            ...(data.title !== undefined ? { title: data.title } : {}),
            ...(nextPublished !== undefined
              ? {
                  isPublished: nextPublished,
                  publishedAt: nextPublished ? new Date() : null,
                }
              : {}),
          },
          select: {
            id: true,
            restaurantId: true,
            title: true,
            isPublished: true,
            publishedAt: true,
            createdAt: true,
            updatedAt: true,
          },
        });

        res.status(200).json({ menu });
      } catch (error: unknown) {
        logServerError('menus_update', error, { requestId: res.locals.requestId });
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao actualizar estado de publicação do cardápio.',
        });
      }
    },
  );

  return router;
}
