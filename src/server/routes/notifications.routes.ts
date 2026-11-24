import { Router } from 'express';
import type { Response } from 'express';
import { getPrismaClient } from '../db/prisma.ts';
import { subscribeUserNotifications } from '../events/orderAlerts.ts';
import type { UnifiedNotificationEventPayload } from '../events/orderAlerts.ts';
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

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (eventName: string, data: unknown) => {
      if (res.writableEnded) return;
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    writeEvent('ready', { connected: true });

    const unsubscribe = subscribeUserNotifications(
      auth.userId,
      (payload: UnifiedNotificationEventPayload) => {
        writeEvent('notification', payload);
        if (payload.category === 'ORDER_STATUS') {
          writeEvent('order_alert', payload);
        }
      },
    );

    const heartbeat = setInterval(() => {
      if (!res.writableEnded) {
        res.write(': ping\n\n');
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
      if (!res.writableEnded) {
        res.end();
      }
    });
  });

  return router;
}
