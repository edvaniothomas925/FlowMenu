import { Router } from 'express';
import type { Response } from 'express';
import { getPrismaClient } from '../db/prisma.ts';
import { getAuthorizedRestaurantMembership, requireAuth } from '../middleware/auth.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import { checkRestaurantBillingAccess } from '../services/subscriptionEnforcement.ts';
import {
  createCategorySchema,
  updateCategorySchema,
  uuidParamSchema,
} from '../../shared/validation.ts';

export function createCategoriesRouter(): Router {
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
        message: 'Sem permissão para consultar categorias deste estabelecimento.',
      });
      return;
    }

    try {
      const prisma = getPrismaClient();
      const categories = await prisma.category.findMany({
        where: { restaurantId },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        select: {
          id: true,
          restaurantId: true,
          menuId: true,
          name: true,
          description: true,
          sortOrder: true,
          isActive: true,
          createdAt: true,
          updatedAt: true,
          _count: {
            select: { products: true },
          },
        },
      });

      res.status(200).json({ categories });
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao carregar categorias.',
      });
    }
  });

  router.post('/', async (req: AuthenticatedRequest, res: Response) => {
    const parsed = createCategorySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Dados da categoria inválidos.',
      });
      return;
    }

    const data = parsed.data;
    const access = getAuthorizedRestaurantMembership(req.auth!, data.restaurantId, [
      'RESTAURANT_ADMIN',
    ]);
    if (!access.allowed) {
      res.status(403).json({
        error: 'TENANT_ACCESS_DENIED',
        message: 'Apenas administradores do restaurante podem criar categorias.',
      });
      return;
    }

    try {
      const prisma = getPrismaClient();
      const billing = await checkRestaurantBillingAccess(prisma, data.restaurantId);
      if (!billing.allowed) {
        res.status(403).json({
          error: 'SUBSCRIPTION_SUSPENDED',
          message:
            billing.evaluation.message ??
            'Conta suspensa por falta de renovação da mensalidade.',
        });
        return;
      }
      let menuId = data.menuId;

      if (menuId) {
        const menu = await prisma.menu.findFirst({
          where: { id: menuId, restaurantId: data.restaurantId },
          select: { id: true },
        });
        if (!menu) {
          res.status(404).json({
            error: 'MENU_NOT_FOUND',
            message: 'Menu não encontrado para este restaurante.',
          });
          return;
        }
      } else {
        const defaultMenu = await prisma.menu.findFirst({
          where: { restaurantId: data.restaurantId },
          orderBy: { createdAt: 'asc' },
          select: { id: true },
        });
        if (defaultMenu) {
          menuId = defaultMenu.id;
        } else {
          const createdMenu = await prisma.menu.create({
            data: {
              restaurantId: data.restaurantId,
              title: 'Cardápio Principal',
              isPublished: false,
            },
            select: { id: true },
          });
          menuId = createdMenu.id;
        }
      }

      const category = await prisma.category.create({
        data: {
          restaurantId: data.restaurantId,
          menuId,
          name: data.name,
          description: data.description ?? null,
          sortOrder: data.sortOrder,
          isActive: data.isActive,
        },
        select: {
          id: true,
          restaurantId: true,
          menuId: true,
          name: true,
          description: true,
          sortOrder: true,
          isActive: true,
          createdAt: true,
          updatedAt: true,
          _count: { select: { products: true } },
        },
      });

      res.status(201).json({ category });
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao criar categoria no PostgreSQL.',
      });
    }
  });

  router.put('/:id', async (req: AuthenticatedRequest, res: Response) => {
    const idCheck = uuidParamSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'ID de categoria inválido.' });
      return;
    }

    const parsed = updateCategorySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Dados de categoria inválidos.',
      });
      return;
    }

    try {
      const prisma = getPrismaClient();
      const existing = await prisma.category.findUnique({
        where: { id: idCheck.data },
        select: { id: true, restaurantId: true },
      });

      if (!existing) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Categoria não encontrada.' });
        return;
      }

      const access = getAuthorizedRestaurantMembership(req.auth!, existing.restaurantId, [
        'RESTAURANT_ADMIN',
      ]);
      if (!access.allowed) {
        res.status(403).json({
          error: 'TENANT_ACCESS_DENIED',
          message: 'Sem permissão para editar categorias deste estabelecimento.',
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

      const category = await prisma.category.update({
        where: { id: existing.id },
        data: {
          ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
          ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
          ...(parsed.data.sortOrder !== undefined ? { sortOrder: parsed.data.sortOrder } : {}),
          ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
        },
        select: {
          id: true,
          restaurantId: true,
          menuId: true,
          name: true,
          description: true,
          sortOrder: true,
          isActive: true,
          createdAt: true,
          updatedAt: true,
          _count: { select: { products: true } },
        },
      });

      res.status(200).json({ category });
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao actualizar categoria.',
      });
    }
  });

  router.delete('/:id', async (req: AuthenticatedRequest, res: Response) => {
    const idCheck = uuidParamSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'ID de categoria inválido.' });
      return;
    }

    try {
      const prisma = getPrismaClient();
      const existing = await prisma.category.findUnique({
        where: { id: idCheck.data },
        select: { id: true, restaurantId: true },
      });

      if (!existing) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Categoria não encontrada.' });
        return;
      }

      const access = getAuthorizedRestaurantMembership(req.auth!, existing.restaurantId, [
        'RESTAURANT_ADMIN',
      ]);
      if (!access.allowed) {
        res.status(403).json({
          error: 'TENANT_ACCESS_DENIED',
          message: 'Sem permissão para eliminar categorias deste estabelecimento.',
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

      await prisma.category.delete({ where: { id: existing.id } });
      res.status(200).json({ deleted: true });
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao eliminar categoria.',
      });
    }
  });

  return router;
}
