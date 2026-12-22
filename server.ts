import 'dotenv/config';
import express from 'express';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createApiApp } from './src/server/app.ts';
import { parseServerEnv } from './src/server/config/env.ts';
import { disconnectPrismaClient, getPrismaClient } from './src/server/db/prisma.ts';
import { ensureDemoPlanAccounts } from './src/server/db/seedDemoPlans.ts';
import { logServerError, logServerWarn } from './src/server/security/logger.ts';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function syncPrismaMigrations(directDatabaseUrl: string | null): Promise<void> {
  const prismaCli = path.resolve(__dirname, 'node_modules/prisma/build/index.js');
  if (!fs.existsSync(prismaCli)) {
    return;
  }
  try {
    await execFileAsync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
      cwd: __dirname,
      timeout: 25000,
      env: directDatabaseUrl
        ? {
            ...process.env,
            DATABASE_URL: directDatabaseUrl,
            DIRECT_URL: directDatabaseUrl,
          }
        : process.env,
    });
  } catch {
    logServerWarn(
      'prisma_migrations',
      'Migrações Prisma pendentes; verifique DATABASE_URL ou execute npm run db:migrate.',
    );
  }
}

async function startServer(): Promise<void> {
  const env = parseServerEnv(process.env);
  const app = createApiApp();
  const httpServer = http.createServer(app);

  if (env.nodeEnv !== 'production') {
    // Prisma 7's generated ESM client assigns globalThis.__dirname, which causes
    // ESM packages like vite-plugin-pwa to resolve ../package.json from src/generated/prisma.
    delete (globalThis as Record<string, unknown>).__dirname;
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexHtml = path.resolve(distDir, 'index.html');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          const normalized = filePath.replaceAll('\\', '/');
          if (normalized.includes('/assets/')) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (
            normalized.endsWith('/sw.js') ||
            normalized.endsWith('/registerSW.js') ||
            normalized.endsWith('/index.html')
          ) {
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
          } else if (normalized.endsWith('/manifest.webmanifest')) {
            res.setHeader('Cache-Control', 'public, max-age=86400');
          }
        },
      }),
    );
    app.get('*', (_req, res) => {
      if (fs.existsSync(indexHtml)) {
        res.setHeader('Cache-Control', 'no-cache, must-revalidate');
        res.sendFile(indexHtml);
        return;
      }
      res.status(503).send('Aplicação ainda não compilada. Execute npm run build.');
    });
  }

  httpServer.listen(env.port, '0.0.0.0', () => {
    console.log(`[FlowMenu] Servidor activo na porta ${env.port} (${env.nodeEnv})`);
    if (env.databaseConfigured) {
      const allowStartupMigrate =
        env.nodeEnv === 'development' &&
        process.env.VERCEL !== '1' &&
        process.env.VERCEL_ENV !== 'preview' &&
        process.env.AUTO_DEV_MIGRATE !== 'false';

      const prepareDb = allowStartupMigrate
        ? syncPrismaMigrations(env.directUrl || env.databaseUrl)
        : Promise.resolve();

      void prepareDb.then(() => {
        if (env.demoAccountsEnabled) {
          return ensureDemoPlanAccounts(getPrismaClient());
        }
        return undefined;
      });
    }
  });

  const handleShutdown = () => {
    httpServer.close(() => {
      void disconnectPrismaClient().finally(() => {
        process.exit(0);
      });
    });
  };
  process.once('SIGINT', handleShutdown);
  process.once('SIGTERM', handleShutdown);
}

startServer().catch((error: unknown) => {
  logServerError('server_startup', error);
  process.exit(1);
});
