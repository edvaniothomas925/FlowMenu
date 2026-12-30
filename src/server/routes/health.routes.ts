import { Router } from 'express';
import type { Request, Response } from 'express';
import { COMMERCIAL_PLANS, PHASE1_MODELS, evaluateSystemStatus } from '../../shared/health.ts';
import type { HealthReport } from '../../shared/health.ts';
import { parseServerEnv } from '../config/env.ts';
import { probeDatabaseConnection } from '../db/prisma.ts';

export function createHealthRouter(): Router {
  const router = Router();

  router.get('/health', async (_req: Request, res: Response) => {
    const env = parseServerEnv(process.env);
    const database = await probeDatabaseConnection();

    const payload: HealthReport = {
      service: 'flowmenu-api',
      phase: 1,
      apiReady: true,
      timestamp: new Date().toISOString(),
      runtime: {
        nodeVersion: env.nodeEnv === 'production' ? 'protected' : process.version,
        environment: env.nodeEnv,
      },
      database,
    };

    const summary = evaluateSystemStatus(database);
    res.status(200).json({
      ...payload,
      summary,
    });
  });

  router.get('/health/db', async (_req: Request, res: Response) => {
    const database = await probeDatabaseConnection();
    const summary = evaluateSystemStatus(database);
    const httpStatus = database.state === 'error' ? 503 : 200;

    res.status(httpStatus).json({
      checkedAt: new Date().toISOString(),
      database,
      summary,
    });
  });

  router.get('/meta/architecture', (_req: Request, res: Response) => {
    const env = parseServerEnv(process.env);
    if (env.nodeEnv === 'production') {
      res.status(404).json({
        error: 'NOT_FOUND',
        message: 'Endpoint não disponível em produção.',
      });
      return;
    }

    res.status(200).json({
      product: 'FlowMenu',
      company: 'FlowBusiness',
      market: 'Angola (Luanda)',
      currency: 'AOA (Kz)',
      currentPhase: 6,
      stack: {
        frontend: ['React 19', 'TypeScript', 'Vite', 'Tailwind CSS', 'React Router', 'Lucide React'],
        backend: ['Node.js', 'Express', 'TypeScript', 'Zod', 'API REST'],
        database: ['PostgreSQL (Neon)', 'Prisma ORM', 'Multi-Tenant (restaurant_id)'],
      },
      models: PHASE1_MODELS,
      plans: COMMERCIAL_PLANS,
      roadmap: [
        { phase: 1, title: 'Fundação Técnica', status: 'completed' },
        { phase: 2, title: 'Autenticação e Multi-Tenancy', status: 'completed' },
        { phase: 3, title: 'Categorias, Produtos e Painel', status: 'completed' },
        { phase: 4, title: 'Cardápio Público, Carrinho, WhatsApp e QR Code', status: 'completed' },
        { phase: 5, title: 'Planos, Assinaturas e Super Admin', status: 'completed' },
        { phase: 6, title: 'Testes, Segurança, Optimização e Deploy', status: 'completed' },
      ],
    });
  });

  return router;
}
