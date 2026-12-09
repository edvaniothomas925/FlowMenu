import compression from 'compression';
import cors from 'cors';
import express from 'express';
import type { Express, NextFunction, Request, Response } from 'express';
import { parseServerEnv } from './config/env.ts';
import { ensureAuthSchemaOnce } from './db/authSchemaSync.ts';
import { getPrismaClient } from './db/prisma.ts';
import { createAdminRouter } from './routes/admin.routes.ts';
import { createAuthRouter } from './routes/auth.routes.ts';
import { createCategoriesRouter } from './routes/categories.routes.ts';
import { createCustomerRouter } from './routes/customer.routes.ts';
import { createHealthRouter } from './routes/health.routes.ts';
import { createMenusRouter } from './routes/menus.routes.ts';
import { createNotificationsRouter } from './routes/notifications.routes.ts';
import { createOrdersRouter } from './routes/orders.routes.ts';
import { createProductsRouter } from './routes/products.routes.ts';
import { createPublicRouter } from './routes/public.routes.ts';
import { createRestaurantsRouter } from './routes/restaurants.routes.ts';
import { createThemesRouter } from './routes/themes.routes.ts';
import { createUploadsRouter } from './routes/uploads.routes.ts';
import { logApiRequest, logServerError, resolveRequestId } from './security/logger.ts';
import { createDistributedRateLimiter } from './security/rateLimit.ts';
import { isAllowedCorsOrigin } from './security/session.ts';

class CorsForbiddenError extends Error {}

export function createApiApp(): Express {
  const app = express();
  const env = parseServerEnv(process.env);

  if (
    env.databaseConfigured &&
    env.nodeEnv !== 'production' &&
    env.nodeEnv !== 'test' &&
    process.env.VERCEL !== '1'
  ) {
    void ensureAuthSchemaOnce(getPrismaClient()).catch(() => {});
  }

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const vercelHosts = [
    process.env.VERCEL_URL,
    process.env.VERCEL_BRANCH_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
  ]
    .map((host) => host?.trim())
    .filter((host): host is string => Boolean(host))
    .map((host) => (host.startsWith('http') ? host : `https://${host}`));

  const allowedOrigins = Array.from(
    new Set([
      ...env.corsOrigin
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
      ...vercelHosts,
    ]),
  );

  app.use((req: Request, res: Response, next: NextFunction) => {
    const requestId = resolveRequestId(req.headers['x-request-id']);
    res.setHeader('X-Request-Id', requestId);
    res.locals.requestId = requestId;

    if (req.path.startsWith('/api')) {
      const startedAt = performance.now();
      res.on('finish', () => {
        const durationMs = performance.now() - startedAt;
        logApiRequest({
          requestId,
          method: req.method,
          path: req.path,
          status: res.statusCode,
          durationMs,
        });
      });
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader(
      'Permissions-Policy',
      'geolocation=(self), camera=(self), microphone=(), payment=(), usb=()',
    );
    if (env.nodeEnv === 'production') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  app.use(
    cors({
      origin: (origin, callback) => {
        if (
          isAllowedCorsOrigin({
            origin,
            allowedOrigins,
            allowDevOrigins: env.allowDevOrigins,
          })
        ) {
          callback(null, true);
          return;
        }
        callback(new CorsForbiddenError('Origem não autorizada pela política CORS.'));
      },
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-Requested-With',
        'X-Request-Id',
        'X-Idempotency-Key',
      ],
      credentials: true,
      maxAge: 600,
    }),
  );

  const globalApiLimiter = createDistributedRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 240,
    keyPrefix: 'global_api',
    message: 'Demasiados pedidos ao servidor num curto período. Aguarde alguns segundos.',
  });

  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Content-Security-Policy', "default-src 'none'; base-uri 'none'; form-action 'none'");
    if (!req.path.startsWith('/public/menus')) {
      res.setHeader('Cache-Control', 'no-store, private');
      res.setHeader('Pragma', 'no-cache');
    }
    next();
  });

  app.use('/api', globalApiLimiter);
  app.use(
    compression({
      threshold: 1024,
      filter: (req, res) => {
        if (req.path.endsWith('/stream') || req.headers.accept?.includes('text/event-stream')) {
          return false;
        }
        return compression.filter(req, res);
      },
    }),
  );
  app.use(express.json({ limit: '512kb' }));

  app.use('/api', createHealthRouter());
  app.use('/api/public', createPublicRouter());
  app.use('/api/auth', createAuthRouter());
  app.use('/api/admin', createAdminRouter());
  app.use('/api/restaurants', createRestaurantsRouter());
  app.use('/api/categories', createCategoriesRouter());
  app.use('/api/products', createProductsRouter());
  app.use('/api/menus', createMenusRouter());
  app.use('/api/themes', createThemesRouter());
  app.use('/api/orders', createOrdersRouter());
  app.use('/api/customer', createCustomerRouter());
  app.use('/api/notifications', createNotificationsRouter());
  app.use('/api/uploads', createUploadsRouter());

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({
      error: 'NOT_FOUND',
      message: 'Endpoint da API não encontrado.',
    });
  });

  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof CorsForbiddenError) {
      res.status(403).json({
        error: 'CORS_FORBIDDEN',
        message: err.message,
      });
      return;
    }

    if (
      err instanceof SyntaxError &&
      typeof err === 'object' &&
      err !== null &&
      'status' in err &&
      (err as { status?: unknown }).status === 400
    ) {
      res.status(400).json({
        error: 'INVALID_JSON',
        message: 'Formato JSON inválido no corpo do pedido.',
      });
      return;
    }

    logServerError('api_unhandled', err, {
      requestId: res.locals.requestId,
      method: req.method,
      path: req.path,
    });
    res.status(500).json({
      error: 'INTERNAL_SERVER_ERROR',
      message: 'Ocorreu um erro interno ao processar o pedido.',
    });
  });

  return app;
}

