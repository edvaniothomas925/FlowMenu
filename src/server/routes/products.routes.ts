import { Prisma } from '../../generated/prisma/client.ts';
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
import { buildPlanUpgradeErrorBody } from '../services/subscriptionEnforcement.ts';
import { parseProductOptionGroups } from '../../shared/productOptions.ts';
import {
  createProductSchema,
  updateProductSchema,
  uuidParamSchema,
} from '../../shared/validation.ts';

interface ResolvedProductResource {
  id: string;
  restaurantId: string;
  priceKz: { toString(): string } | number;
  imageUrl: string | null;
  promoPriceKz: { toString(): string } | number | null;
  promoLabel: string | null;
  optionsJson: unknown;
}

type CreateProductPayload = ReturnType<typeof createProductSchema.parse>;
type UpdateProductPayload = ReturnType<typeof updateProductSchema.parse>;

interface ProductRequest extends AuthenticatedRequest {
  validatedCreateProduct?: CreateProductPayload;
  validatedUpdateProduct?: UpdateProductPayload;
  isAvailabilityOnlyUpdate?: boolean;
}

function validateCreateProductBody(
  req: ProductRequest,
  res: Response,
  next: NextFunction,
): void {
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

  req.validatedCreateProduct = data;
  next();
}

function validateUpdateProductBody(
  req: ProductRequest,
  res: Response,
  next: NextFunction,
): void {
  const parsed = updateProductSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: parsed.error.issues[0]?.message ?? 'Dados de actualização inválidos.',
    });
    return;
  }

  const data = parsed.data;
  req.validatedUpdateProduct = data;
  req.isAvailabilityOnlyUpdate =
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
  next();
}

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

  router.get(
    '/',
    requireRestaurantPlanContext({
      source: 'query',
      allowedRoles: ['RESTAURANT_ADMIN', 'STAFF'],
      requireActiveBilling: false,
      accessDeniedMessage: 'Sem permissão para consultar produtos deste estabelecimento.',
    }),
    async (req: AuthenticatedRequest, res: Response) => {
      const restaurantId = req.restaurantBilling!.restaurantId;

      const categoryIdRaw =
        typeof req.query.categoryId === 'string' ? req.query.categoryId.trim() : '';
      const searchRaw = typeof req.query.search === 'string' ? req.query.search.trim() : '';
      const availableRaw =
        typeof req.query.available === 'string' ? req.query.available.trim() : '';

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
      } catch (error: unknown) {
        logServerError('products_list', error, { requestId: res.locals.requestId });
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao carregar produtos.',
        });
      }
    },
  );

  router.post(
    '/',
    validateCreateProductBody,
    requireRestaurantPlanContext({
      source: 'body',
      allowedRoles: ['RESTAURANT_ADMIN'],
      requireActiveBilling: true,
      accessDeniedMessage: 'Apenas administradores do restaurante podem criar produtos.',
    }),
    async (req: ProductRequest, res: Response) => {
      const data = req.validatedCreateProduct!;
      const billing = req.restaurantBilling!;

      if (data.imageUrl && !billing.entitlements.productImages) {
        res.status(403).json(buildPlanUpgradeErrorBody('productImages', billing.effectivePlan));
        return;
      }
      if (
        ((data.promoPriceKz !== undefined && data.promoPriceKz !== null) || data.promoLabel) &&
        !billing.entitlements.promoPricing
      ) {
        res.status(403).json(buildPlanUpgradeErrorBody('promoPricing', billing.effectivePlan));
        return;
      }
      if (data.optionsJson && data.optionsJson.length > 0 && !billing.entitlements.productOptions) {
        res.status(403).json(buildPlanUpgradeErrorBody('productOptions', billing.effectivePlan));
        return;
      }

      try {
        const prisma = getPrismaClient();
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
      } catch (error: unknown) {
        logServerError('products_create', error, { requestId: res.locals.requestId });
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao criar produto no PostgreSQL.',
        });
      }
    },
  );

  router.put(
    '/:id',
    validateUpdateProductBody,
    requireResourcePlanContext<ResolvedProductResource>({
      invalidIdMessage: 'ID de produto inválido.',
      notFoundMessage: 'Produto não encontrado.',
      resolveResource: (prisma, productId) =>
        prisma.product.findUnique({
          where: { id: productId },
          select: {
            id: true,
            restaurantId: true,
            priceKz: true,
            imageUrl: true,
            promoPriceKz: true,
            promoLabel: true,
            optionsJson: true,
          },
        }),
      allowedRoles: (req) =>
        (req as ProductRequest).isAvailabilityOnlyUpdate
          ? ['RESTAURANT_ADMIN', 'STAFF']
          : ['RESTAURANT_ADMIN'],
      staffPermission: (req) =>
        (req as ProductRequest).isAvailabilityOnlyUpdate ? 'canManageAvailability' : null,
      requireActiveBilling: true,
      accessDeniedMessage: 'Sem permissão para alterar este produto.',
      staffDeniedMessage:
        'A sua conta de funcionário não tem permissão para alterar disponibilidade.',
    }),
    async (req: ProductRequest, res: Response) => {
      const data = req.validatedUpdateProduct!;
      const existing = req.resolvedResource as ResolvedProductResource;
      const billing = req.restaurantBilling!;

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

      if (
        !billing.entitlements.productImages &&
        data.imageUrl &&
        data.imageUrl !== (existing.imageUrl ?? '')
      ) {
        res.status(403).json(buildPlanUpgradeErrorBody('productImages', billing.effectivePlan));
        return;
      }

      if (!billing.entitlements.promoPricing) {
        const existingPromoPrice =
          existing.promoPriceKz !== null ? Number(existing.promoPriceKz) : null;
        const promoPriceChanged =
          data.promoPriceKz !== undefined &&
          data.promoPriceKz !== null &&
          data.promoPriceKz !== existingPromoPrice;
        const promoLabelChanged =
          data.promoLabel !== undefined &&
          Boolean(data.promoLabel) &&
          data.promoLabel !== (existing.promoLabel ?? '');
        if (promoPriceChanged || promoLabelChanged) {
          res.status(403).json(buildPlanUpgradeErrorBody('promoPricing', billing.effectivePlan));
          return;
        }
      }

      if (
        !billing.entitlements.productOptions &&
        data.optionsJson !== undefined &&
        data.optionsJson &&
        data.optionsJson.length > 0
      ) {
        const nextOptions = parseProductOptionGroups(data.optionsJson);
        const existingOptions = parseProductOptionGroups(existing.optionsJson);
        if (JSON.stringify(nextOptions) !== JSON.stringify(existingOptions)) {
          res.status(403).json(buildPlanUpgradeErrorBody('productOptions', billing.effectivePlan));
          return;
        }
      }

      try {
        const prisma = getPrismaClient();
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
            ...(data.imageUrl !== undefined
              ? { imageUrl: data.imageUrl ? data.imageUrl : null }
              : {}),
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
      } catch (error: unknown) {
        logServerError('products_update', error, { requestId: res.locals.requestId });
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao actualizar produto.',
        });
      }
    },
  );

  router.delete(
    '/:id',
    requireResourcePlanContext({
      invalidIdMessage: 'ID de produto inválido.',
      notFoundMessage: 'Produto não encontrado.',
      resolveResource: (prisma, productId) =>
        prisma.product.findUnique({
          where: { id: productId },
          select: { id: true, restaurantId: true },
        }),
      allowedRoles: ['RESTAURANT_ADMIN'],
      requireActiveBilling: true,
      accessDeniedMessage: 'Sem permissão para eliminar produtos deste estabelecimento.',
    }),
    async (req: AuthenticatedRequest, res: Response) => {
      const existing = req.resolvedResource as { id: string; restaurantId: string };
      try {
        const prisma = getPrismaClient();
        await prisma.product.delete({ where: { id: existing.id } });
        res.status(200).json({ deleted: true });
      } catch (error: unknown) {
        logServerError('products_delete', error, { requestId: res.locals.requestId });
        res.status(503).json({
          error: 'DATABASE_ERROR',
          message: 'Erro ao eliminar produto.',
        });
      }
    },
  );

  return router;
}
