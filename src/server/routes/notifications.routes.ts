import { Router } from 'express';
import type { Response } from 'express';
import { getPrismaClient } from '../db/prisma.ts';
import { subscribeUserNotifications } from '../events/orderAlerts.ts';
import type { UnifiedNotificationEventPayload } from '../events/orderAlerts.ts';
import { openBoundedSseStream } from '../events/sseStream.ts';
import { requireAuth } from '../middleware/auth.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import {
  listUnifiedNotificationsForUser,
  markUnifiedNotificationsRead,
} from '../services/notifications.ts';
import { markNotificationsReadSchema } from '../../shared/validation.ts';

export function createNotificationsRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/', async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    try {
      const prisma = getPrismaClient();
      const result = await listUnifiedNotificationsForUser(prisma, auth.userId);
      res.status(200).json(result);
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao consultar notificações.',
      });
    }
  });

  router.patch('/read', async (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;
    const parsed = markNotificationsReadSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Dados inválidos.',
      });
      return;
    }

    try {
      const prisma = getPrismaClient();
      const result = await markUnifiedNotificationsRead(
        prisma,
        auth.userId,
        parsed.data.notificationId,
      );
      res.status(200).json(result);
    } catch {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: 'Erro ao actualizar estado das notificações.',
      });
    }
  });

  router.get('/stream', (req: AuthenticatedRequest, res: Response) => {
    const auth = req.auth!;

    openBoundedSseStream(req, res, {
      subscribe: (writeEvent) =>
        subscribeUserNotifications(auth.userId, (payload: UnifiedNotificationEventPayload) => {
          writeEvent('notification', payload);
          if (payload.category === 'ORDER_STATUS') {
            writeEvent('order_alert', payload);
          }
        }),
    });
  });

  return router;
}
