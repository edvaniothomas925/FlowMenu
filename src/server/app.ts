import cors from 'cors';
import express from 'express';
import type { Express, NextFunction, Request, Response } from 'express';
import { parseServerEnv } from './config/env.ts';
import { createAdminRouter } from './routes/admin.routes.ts';
import { createAuthRouter } from './routes/auth.routes.ts';
import { createCategoriesRouter } from './routes/categories.routes.ts';
import { createCustomerRouter } from './routes/customer.routes.ts';
import { createHealthRouter } from './routes/health.routes.ts';
import { createMenusRouter } from './routes/menus.routes.ts';
import { createOrdersRouter } from './routes/orders.routes.ts';
import { createProductsRouter } from './routes/products.routes.ts';
import { createPublicRouter } from './routes/public.routes.ts';
import { createRestaurantsRouter } from './routes/restaurants.routes.ts';
import { createThemesRouter } from './routes/themes.routes.ts';
import { createUploadsRouter } from './routes/uploads.routes.ts';

export function createApiApp(): Express {
  const app = express();
  const env = parseServerEnv(process.env);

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

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          callback(null, true);
          return;
        }
        if (allowedOrigins.includes(origin) || env.nodeEnv === 'development') {
          callback(null, true);
          return;
        }
        callback(new Error('Origem não autorizada pela política CORS.'));
      },
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
      credentials: false,
    }),
  );

  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '1mb' }));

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
  app.use('/api/uploads', createUploadsRouter());

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({
      error: 'NOT_FOUND',
      message: 'Endpoint da API não encontrado.',
    });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : 'Erro interno no servidor.';
    console.error('[FlowMenu API Error]:', message);
    res.status(500).json({
      error: 'INTERNAL_SERVER_ERROR',
      message: 'Ocorreu um erro interno ao processar o pedido.',
    });
  });

  return app;
}
