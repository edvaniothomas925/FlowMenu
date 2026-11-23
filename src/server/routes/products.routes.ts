import { Prisma } from '@prisma/client';
import { Router } from 'express';
import type { Response } from 'express';
import { getPrismaClient } from '../db/prisma.ts';
import { getAuthorizedRestaurantMembership, requireAuth } from '../middleware/auth.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import { checkRestaurantBillingAccess } from '../services/subscriptionEnforcement.ts';
import { parseProductOptionGroups } from '../../shared/productOptions.ts';
import {
  createProductSchema,
  updateProductSchema,
  uuidParamSchema,
} from '../../shared/validation.ts';

function serializeProduct(item: {
  id: string;
  restaurantId: string;
  categoryId: string;
  name: string;
  description: string | null;
  priceKz: { toString(): string } | number;
  promoPriceKz: { toString(): string } | number | null;
  promoLabel: string | null;
  optionsJson: unknown;
  imageUrl: string | null;
  isAvailable: boolean;
  isFeatured: boolean;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
  category?: { id: string; name: string };
}) {
  return {
    ...item,
    priceKz: Number(item.priceKz),
    promoPriceKz: item.promoPriceKz !== null ? Number(item.promoPriceKz) : null,
    optionsJson: parseProductOptionGroups(item.optionsJson),
  };
}

export function createProductsRouter(): Router {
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
        message: 'Sem permissão para consultar produtos deste estabelecimento.',
      });
      return;
    }

    const categoryIdRaw = typeof req.query.categoryId === 'string' ? req.query.categoryId.trim() : '';
    const searchRaw = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const availableRaw = typeof req.query.available === 'string' ? req.query.available.trim() : '';

    const whereClause: Record<string, unknown> = { restaurantId };

    if (categoryIdRaw) {
      const catCheck = uuidParamSchema.safeParse(categoryIdRaw);
      if (!catCheck.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: 'categoryId inválido.' });
        return;
      }
      whereClause.categoryId = catCheck.data;
    }

    if (availableRaw === 'true') whereClause.isAvailable = true;
    if (availableRaw === 'false') whereClause.isAvailable = false;

    if (searchRaw) {
      whereClause.OR = [
        { name: { contains: searchRaw, mode: 'insensitive' } },
        { description: { contains: searchRaw, mode: 'insensitive' } },
      ];
    }

    try {
      const prisma = getPrismaClient();
      const products = await prisma.product.findMany({
        where: whereClause,
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
        select: {
          id: true,
          restaurantId: true,
          categoryId: true,
          name: true,
          description: true,
          priceKz: true,
          promoPriceKz: true,
          promoLabel: true,
          optionsJson: true,
          imageUrl: true,
          isAvailable: true,
          isFeatured: true,
          sortOrder: true,
          createdAt: true,
          updatedAt: true,
          category: {
            select: { id: true, name: true },
          },
        },
      });

      res.status(200).json({
        products: products.map(serializeProduct),
      });
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao carregar produtos.',
      });
    }
  });

  router.post('/', async (req: AuthenticatedRequest, res: Response) => {
    const parsed = createProductSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Dados do produto inválidos.',
      });
      return;
    }

    const data = parsed.data;
    if (
      data.promoPriceKz !== undefined &&
      data.promoPriceKz !== null &&
      data.promoPriceKz > data.priceKz
    ) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'O preço promocional deve ser inferior ou igual ao preço normal.',
      });
      return;
    }

    const access = getAuthorizedRestaurantMembership(req.auth!, data.restaurantId, [
      'RESTAURANT_ADMIN',
    ]);
    if (!access.allowed) {
      res.status(403).json({
        error: 'TENANT_ACCESS_DENIED',
        message: 'Apenas administradores do restaurante podem criar produtos.',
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
      const category = await prisma.category.findFirst({
        where: { id: data.categoryId, restaurantId: data.restaurantId },
        select: { id: true },
      });

      if (!category) {
        res.status(404).json({
          error: 'CATEGORY_NOT_FOUND',
          message: 'A categoria seleccionada não pertence a este restaurante.',
        });
        return;
      }

      const normalizedOptions =
        data.optionsJson && data.optionsJson.length > 0
          ? parseProductOptionGroups(data.optionsJson)
          : null;

      const product = await prisma.product.create({
        data: {
          restaurantId: data.restaurantId,
          categoryId: data.categoryId,
          name: data.name,
          description: data.description ?? null,
          priceKz: data.priceKz.toFixed(2),
          promoPriceKz:
            data.promoPriceKz !== undefined && data.promoPriceKz !== null
              ? data.promoPriceKz.toFixed(2)
              : null,
          promoLabel: data.promoLabel ? data.promoLabel : null,
          optionsJson: normalizedOptions
            ? (normalizedOptions as unknown as Prisma.InputJsonValue)
            : Prisma.DbNull,
          imageUrl: data.imageUrl ? data.imageUrl : null,
          isAvailable: data.isAvailable,
          isFeatured: data.isFeatured,
          sortOrder: data.sortOrder,
        },
        select: {
          id: true,
          restaurantId: true,
          categoryId: true,
          name: true,
          description: true,
          priceKz: true,
          promoPriceKz: true,
          promoLabel: true,
          optionsJson: true,
          imageUrl: true,
          isAvailable: true,
          isFeatured: true,
          sortOrder: true,
          createdAt: true,
          updatedAt: true,
          category: { select: { id: true, name: true } },
        },
      });

      res.status(201).json({ product: serializeProduct(product) });
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao criar produto no PostgreSQL.',
      });
    }
  });

  router.put('/:id', async (req: AuthenticatedRequest, res: Response) => {
    const idCheck = uuidParamSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'ID de produto inválido.' });
      return;
    }

    const parsed = updateProductSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Dados de actualização inválidos.',
      });
      return;
    }

    const data = parsed.data;

    try {
      const prisma = getPrismaClient();
      const existing = await prisma.product.findUnique({
        where: { id: idCheck.data },
        select: { id: true, restaurantId: true, priceKz: true },
      });

      if (!existing) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Produto não encontrado.' });
        return;
      }

      const effectiveBasePrice = data.priceKz ?? Number(existing.priceKz);
      if (
        data.promoPriceKz !== undefined &&
        data.promoPriceKz !== null &&
        data.promoPriceKz > effectiveBasePrice
      ) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: 'O preço promocional deve ser inferior ou igual ao preço normal.',
        });
        return;
      }

      const isAvailabilityOnly =
        data.isAvailable !== undefined &&
        data.categoryId === undefined &&
        data.name === undefined &&
        data.description === undefined &&
        data.priceKz === undefined &&
        data.promoPriceKz === undefined &&
        data.promoLabel === undefined &&
        data.optionsJson === undefined &&
        data.imageUrl === undefined &&
        data.isFeatured === undefined &&
        data.sortOrder === undefined;

      const access = getAuthorizedRestaurantMembership(
        req.auth!,
        existing.restaurantId,
        isAvailabilityOnly ? ['RESTAURANT_ADMIN', 'STAFF'] : ['RESTAURANT_ADMIN'],
      );

      if (!access.allowed) {
        res.status(403).json({
          error: 'TENANT_ACCESS_DENIED',
          message: 'Sem permissão para alterar este produto.',
        });
        return;
      }

      if (
        isAvailabilityOnly &&
        access.membership?.role === 'STAFF' &&
        !access.membership.canManageAvailability
      ) {
        res.status(403).json({
          error: 'STAFF_PERMISSION_DENIED',
          message: 'A sua conta de funcionário não tem permissão para alterar disponibilidade.',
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

      if (data.categoryId !== undefined) {
        const targetCategory = await prisma.category.findFirst({
          where: { id: data.categoryId, restaurantId: existing.restaurantId },
          select: { id: true },
        });
        if (!targetCategory) {
          res.status(404).json({
            error: 'CATEGORY_NOT_FOUND',
            message: 'A categoria seleccionada não pertence a este restaurante.',
          });
          return;
        }
      }

      const normalizedOptions =
        data.optionsJson !== undefined
          ? data.optionsJson && data.optionsJson.length > 0
            ? parseProductOptionGroups(data.optionsJson)
            : null
          : undefined;

      const product = await prisma.product.update({
        where: { id: existing.id },
        data: {
          ...(data.categoryId !== undefined ? { categoryId: data.categoryId } : {}),
          ...(data.name !== undefined ? { name: data.name } : {}),
          ...(data.description !== undefined ? { description: data.description } : {}),
          ...(data.priceKz !== undefined ? { priceKz: data.priceKz.toFixed(2) } : {}),
          ...(data.promoPriceKz !== undefined
            ? {
                promoPriceKz:
                  data.promoPriceKz !== null ? data.promoPriceKz.toFixed(2) : null,
              }
            : {}),
          ...(data.promoLabel !== undefined
            ? { promoLabel: data.promoLabel ? data.promoLabel : null }
            : {}),
          ...(normalizedOptions !== undefined
            ? {
                optionsJson: normalizedOptions
                  ? (normalizedOptions as unknown as Prisma.InputJsonValue)
                  : Prisma.DbNull,
              }
            : {}),
          ...(data.imageUrl !== undefined ? { imageUrl: data.imageUrl ? data.imageUrl : null } : {}),
          ...(data.isAvailable !== undefined ? { isAvailable: data.isAvailable } : {}),
          ...(data.isFeatured !== undefined ? { isFeatured: data.isFeatured } : {}),
          ...(data.sortOrder !== undefined ? { sortOrder: data.sortOrder } : {}),
        },
        select: {
          id: true,
          restaurantId: true,
          categoryId: true,
          name: true,
          description: true,
          priceKz: true,
          promoPriceKz: true,
          promoLabel: true,
          optionsJson: true,
          imageUrl: true,
          isAvailable: true,
          isFeatured: true,
          sortOrder: true,
          createdAt: true,
          updatedAt: true,
          category: { select: { id: true, name: true } },
        },
      });

      res.status(200).json({ product: serializeProduct(product) });
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao actualizar produto.',
      });
    }
  });

  router.delete('/:id', async (req: AuthenticatedRequest, res: Response) => {
    const idCheck = uuidParamSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'ID de produto inválido.' });
      return;
    }

    try {
      const prisma = getPrismaClient();
      const existing = await prisma.product.findUnique({
        where: { id: idCheck.data },
        select: { id: true, restaurantId: true },
      });

      if (!existing) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Produto não encontrado.' });
        return;
      }

      const access = getAuthorizedRestaurantMembership(req.auth!, existing.restaurantId, [
        'RESTAURANT_ADMIN',
      ]);
      if (!access.allowed) {
        res.status(403).json({
          error: 'TENANT_ACCESS_DENIED',
          message: 'Sem permissão para eliminar produtos deste estabelecimento.',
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

      await prisma.product.delete({ where: { id: existing.id } });
      res.status(200).json({ deleted: true });
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao eliminar produto.',
      });
    }
  });

  return router;
}
