import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { requireAuth } from '../middleware/auth.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import {
  requirePlanFeature,
  requireRestaurantPlanContext,
} from '../middleware/planGate.ts';
import { buildCloudinarySignature, getCloudinaryConfig } from '../security/cloudinary.ts';
import { createRateLimiter } from '../security/rateLimit.ts';
import { cloudinarySignatureRequestSchema } from '../../shared/validation.ts';

const uploadSignatureLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 40,
  keyPrefix: 'upload_signature',
  message: 'Demasiados pedidos de envio de imagem em pouco tempo. Aguarde alguns minutos.',
});

function validateSignatureBody(req: Request, res: Response, next: NextFunction): void {
  const parsed = cloudinarySignatureRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: parsed.error.issues[0]?.message ?? 'Pedido de assinatura inválido.',
    });
    return;
  }
  req.body = parsed.data;
  next();
}

export function createUploadsRouter(): Router {
  const router = Router();

  router.get('/status', requireAuth, (_req: Request, res: Response) => {
    const config = getCloudinaryConfig();
    res.status(200).json({
      provider: 'cloudinary',
      configured: config.configured,
    });
  });

  router.post(
    '/signature',
    uploadSignatureLimiter,
    requireAuth,
    validateSignatureBody,
    requireRestaurantPlanContext({
      source: 'body',
      allowedRoles: ['RESTAURANT_ADMIN'],
      requireActiveBilling: true,
      accessDeniedMessage: 'Sem permissão para carregar imagens para este estabelecimento.',
    }),
    requirePlanFeature((req) =>
      (req.body as { assetType?: string }).assetType === 'product'
        ? 'productImages'
        : 'brandImages',
    ),
    (req: AuthenticatedRequest, res: Response) => {
      const config = getCloudinaryConfig();
      if (!config.configured || !config.cloudName || !config.apiKey || !config.apiSecret) {
        res.status(503).json({
          error: 'CLOUDINARY_UNCONFIGURED',
          message:
            'Cloudinary ainda não configurado no servidor. Defina CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY e CLOUDINARY_API_SECRET nas variáveis de ambiente.',
        });
        return;
      }

      const body = req.body as { restaurantId: string; assetType: 'product' | 'logo' | 'cover' };
      const timestamp = Math.floor(Date.now() / 1000);
      const folder = `flowmenu/${body.restaurantId}/${body.assetType}`;
      const signature = buildCloudinarySignature({ folder, timestamp }, config.apiSecret);

      res.status(200).json({
        cloudName: config.cloudName,
        apiKey: config.apiKey,
        timestamp,
        folder,
        signature,
        uploadUrl: `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/image/upload`,
      });
    },
  );

  return router;
}
