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
import {
  createCategorySchema,
  updateCategorySchema,
} from '../../shared/validation.ts';

type CreateCategoryPayload = ReturnType<typeof createCategorySchema.parse>;
type UpdateCategoryPayload = ReturnType<typeof updateCategorySchema.parse>;

interface CategoryRequest extends AuthenticatedRequest {
  validatedCreateCategory?: CreateCategoryPayload;
  validatedUpdateCategory?: UpdateCategoryPayload;
}

function validateCreateCategoryBody(
  req: CategoryRequest,
  res: Response,
  next: NextFunction,
): void {
  const parsed = createCategorySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: parsed.error.issues[0]?.message ?? 'Dados da categoria inválidos.',
    });
    return;
  }
  req.validatedCreateCategory = parsed.data;
  next();
}

function validateUpdateCategoryBody(
  req: CategoryRequest,
  res: Response,
  next: NextFunction,
): void {
  const parsed = updateCategorySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: parsed.error.issues[0]?.message ?? 'Dados de categoria inválidos.',
    });
    return;
  }
  req.validatedUpdateCategory = parsed.data;
  next();
}

export function createCategoriesRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    requireRestaurantPlanContext({
      source: 'query',
      allowedRoles: ['RESTAURANT_ADMIN', 'STAFF'],
      requireActiveBilling: false,
      accessDeniedMessage: 'Sem permissão para consultar categorias deste estabelecimento.',
    }),
    async (req: AuthenticatedRequest, res: Response) => {
      const restaurantId = req.restaurantBilling!.restaurantId;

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
      } catch (error: unknown) {
        logServerError('categories_list', error, { requestId: res.locals.requestId });
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao carregar categorias.',
        });
      }
    },
  );

  router.post(
    '/',
    validateCreateCategoryBody,
    requireRestaurantPlanContext({
      source: 'body',
      allowedRoles: ['RESTAURANT_ADMIN'],
      requireActiveBilling: true,
      accessDeniedMessage: 'Apenas administradores do restaurante podem criar categorias.',
    }),
    async (req: CategoryRequest, res: Response) => {
      const data = req.validatedCreateCategory!;

      try {
        const prisma = getPrismaClient();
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
      } catch (error: unknown) {
        logServerError('categories_create', error, { requestId: res.locals.requestId });
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao criar categoria no PostgreSQL.',
        });
      }
    },
  );

  router.put(
    '/:id',
    validateUpdateCategoryBody,
    requireResourcePlanContext({
      invalidIdMessage: 'ID de categoria inválido.',
      notFoundMessage: 'Categoria não encontrada.',
      resolveResource: (prisma, categoryId) =>
        prisma.category.findUnique({
          where: { id: categoryId },
          select: { id: true, restaurantId: true },
        }),
      allowedRoles: ['RESTAURANT_ADMIN'],
      requireActiveBilling: true,
      accessDeniedMessage: 'Sem permissão para editar categorias deste estabelecimento.',
    }),
    async (req: CategoryRequest, res: Response) => {
      const existing = req.resolvedResource as { id: string; restaurantId: string };
      const data = req.validatedUpdateCategory!;

      try {
        const prisma = getPrismaClient();
        const category = await prisma.category.update({
          where: { id: existing.id },
          data: {
            ...(data.name !== undefined ? { name: data.name } : {}),
            ...(data.description !== undefined ? { description: data.description } : {}),
            ...(data.sortOrder !== undefined ? { sortOrder: data.sortOrder } : {}),
            ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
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
      } catch (error: unknown) {
        logServerError('categories_update', error, { requestId: res.locals.requestId });
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao actualizar categoria.',
        });
      }
    },
  );

  router.delete(
    '/:id',
    requireResourcePlanContext({
      invalidIdMessage: 'ID de categoria inválido.',
      notFoundMessage: 'Categoria não encontrada.',
      resolveResource: (prisma, categoryId) =>
        prisma.category.findUnique({
          where: { id: categoryId },
          select: { id: true, restaurantId: true },
        }),
      allowedRoles: ['RESTAURANT_ADMIN'],
      requireActiveBilling: true,
      accessDeniedMessage: 'Sem permissão para eliminar categorias deste estabelecimento.',
    }),
    async (req: AuthenticatedRequest, res: Response) => {
      const existing = req.resolvedResource as { id: string; restaurantId: string };

      try {
        const prisma = getPrismaClient();
        await prisma.category.delete({ where: { id: existing.id } });
        res.status(200).json({ deleted: true });
      } catch (error: unknown) {
        logServerError('categories_delete', error, { requestId: res.locals.requestId });
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao eliminar categoria.',
        });
      }
    },
  );

  return router;
}
