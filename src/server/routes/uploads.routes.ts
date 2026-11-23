import { Router } from 'express';
import type { Request, Response } from 'express';
import { parseServerEnv } from '../config/env.ts';
import { getPrismaClient } from '../db/prisma.ts';
import { getAuthorizedRestaurantMembership, requireAuth } from '../middleware/auth.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import { buildCloudinarySignature, getCloudinaryConfig } from '../security/cloudinary.ts';
import { checkRestaurantBillingAccess } from '../services/subscriptionEnforcement.ts';
import { cloudinarySignatureRequestSchema } from '../../shared/validation.ts';

export function createUploadsRouter(): Router {
  const router = Router();

  router.get('/status', requireAuth, (_req: Request, res: Response) => {
    const config = getCloudinaryConfig();
    res.status(200).json({
      provider: 'cloudinary',
      configured: config.configured,
    });
  });

  router.post('/signature', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const config = getCloudinaryConfig();
    if (!config.configured || !config.cloudName || !config.apiKey || !config.apiSecret) {
      res.status(503).json({
        error: 'CLOUDINARY_UNCONFIGURED',
        message:
          'Cloudinary ainda não configurado no servidor. Defina CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY e CLOUDINARY_API_SECRET nas variáveis de ambiente.',
      });
      return;
    }

    const parsed = cloudinarySignatureRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Pedido de assinatura inválido.',
      });
      return;
    }

    const access = getAuthorizedRestaurantMembership(req.auth!, parsed.data.restaurantId, [
      'RESTAURANT_ADMIN',
    ]);
    if (!access.allowed) {
      res.status(403).json({
        error: 'TENANT_ACCESS_DENIED',
        message: 'Sem permissão para carregar imagens para este estabelecimento.',
      });
      return;
    }

    if (parseServerEnv(process.env).databaseConfigured) {
      const billing = await checkRestaurantBillingAccess(
        getPrismaClient(),
        parsed.data.restaurantId,
      );
      if (!billing.allowed) {
        res.status(403).json({
          error: 'SUBSCRIPTION_SUSPENDED',
          message:
            billing.evaluation.message ??
            'Conta suspensa por falta de renovação da mensalidade.',
        });
        return;
      }
    }

    const timestamp = Math.floor(Date.now() / 1000);
    const folder = `flowmenu/${parsed.data.restaurantId}/${parsed.data.assetType}`;
    const signature = buildCloudinarySignature({ folder, timestamp }, config.apiSecret);

    res.status(200).json({
      cloudName: config.cloudName,
      apiKey: config.apiKey,
      timestamp,
      folder,
      signature,
      uploadUrl: `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/image/upload`,
    });
  });

  return router;
}
