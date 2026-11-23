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

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function syncPrismaMigrations(): Promise<void> {
  const prismaCli = path.resolve(__dirname, 'node_modules/prisma/build/index.js');
  if (!fs.existsSync(prismaCli)) {
    return;
  }
  try {
    await execFileAsync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
      cwd: __dirname,
      timeout: 25000,
    });
    console.log('[FlowMenu] Migrações Prisma verificadas no PostgreSQL.');
  } catch {
    console.warn('[FlowMenu] Migrações Prisma pendentes; verifique DATABASE_URL ou execute npm run db:migrate.');
  }
}

async function startServer(): Promise<void> {
  const env = parseServerEnv(process.env);
  const app = createApiApp();
  const httpServer = http.createServer(app);

  if (env.nodeEnv !== 'production') {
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
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
        return;
      }
      res.status(503).send('Aplicação ainda não compilada. Execute npm run build.');
    });
  }

  httpServer.listen(env.port, '0.0.0.0', () => {
    console.log(`[FlowMenu] Servidor activo na porta ${env.port} (${env.nodeEnv})`);
    if (env.databaseConfigured) {
      void syncPrismaMigrations();
    }
  });
}

startServer().catch((error: unknown) => {
  console.error('[FlowMenu] Falha ao iniciar servidor:', error);
  process.exit(1);
});
