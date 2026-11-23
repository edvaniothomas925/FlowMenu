import { Router } from 'express';
import type { Response } from 'express';
import { getPrismaClient } from '../db/prisma.ts';
import { getAuthorizedRestaurantMembership, requireAuth } from '../middleware/auth.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import { checkRestaurantBillingAccess } from '../services/subscriptionEnforcement.ts';
import { updateMenuSchema, uuidParamSchema } from '../../shared/validation.ts';

export function createMenusRouter(): Router {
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
        message: 'Sem permissão para consultar cardápios deste estabelecimento.',
      });
      return;
    }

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
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao carregar cardápios.',
      });
    }
  });

  router.put('/:id', async (req: AuthenticatedRequest, res: Response) => {
    const idCheck = uuidParamSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'ID de menu inválido.' });
      return;
    }

    const parsed = updateMenuSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Dados de menu inválidos.',
      });
      return;
    }

    try {
      const prisma = getPrismaClient();
      const existing = await prisma.menu.findUnique({
        where: { id: idCheck.data },
        select: { id: true, restaurantId: true, isPublished: true },
      });

      if (!existing) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Cardápio não encontrado.' });
        return;
      }

      const access = getAuthorizedRestaurantMembership(req.auth!, existing.restaurantId, [
        'RESTAURANT_ADMIN',
      ]);
      if (!access.allowed) {
        res.status(403).json({
          error: 'TENANT_ACCESS_DENIED',
          message: 'Apenas administradores podem publicar ou ocultar o cardápio.',
        });
        return;
      }

      const billing = await checkRestaurantBillingAccess(prisma, existing.restaurantId);
      if (!billing.allowed) {
        res.status(403).json({
          error: 'SUBSCRIPTION_SUSPENDED',
          message:
            billing.evaluation.message ??
            'Conta suspensa por falta de renovação da mensalidade.',
        });
        return;
      }

      const nextPublished = parsed.data.isPublished;
      const menu = await prisma.menu.update({
        where: { id: existing.id },
        data: {
          ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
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
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao actualizar estado de publicação do cardápio.',
      });
    }
  });

  return router;
}
