import { PrismaClient } from '@prisma/client';
import type { DatabaseProbe } from '../../shared/health.ts';
import { parseServerEnv } from '../config/env.ts';

declare global {
  var _flowmenuPrisma: PrismaClient | undefined;
}

const EXPECTED_TABLES = [
  'users',
  'restaurants',
  'memberships',
  'menus',
  'categories',
  'products',
  'orders',
  'order_items',
  'subscriptions',
  'payments',
  'themes',
  'restaurant_settings',
] as const;

export function getPrismaClient(): PrismaClient {
  if (!globalThis._flowmenuPrisma) {
    globalThis._flowmenuPrisma = new PrismaClient({
      log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    });
  }
  return globalThis._flowmenuPrisma;
}

export async function probeDatabaseConnection(): Promise<DatabaseProbe> {
  const env = parseServerEnv(process.env);

  if (!env.databaseConfigured || !env.databaseUrl) {
    return {
      configured: false,
      state: 'unconfigured',
      latencyMs: null,
      schemaReady: false,
      tableCount: 0,
      message: env.databaseValidationMessage ?? 'DATABASE_URL não configurada.',
    };
  }

  const startedAt = performance.now();

  try {
    const prisma = getPrismaClient();
    await prisma.$queryRaw`SELECT 1`;

    const rows = await prisma.$queryRaw<Array<{ table_name: string }>>`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
    `;

    const existingTables = new Set(rows.map((row) => row.table_name));
    const matchedCount = EXPECTED_TABLES.filter((table) => existingTables.has(table)).length;
    const latencyMs = Math.round(performance.now() - startedAt);
    const schemaReady = matchedCount === EXPECTED_TABLES.length;

    return {
      configured: true,
      state: 'connected',
      latencyMs,
      schemaReady,
      tableCount: matchedCount,
      message: schemaReady
        ? 'Ligação PostgreSQL activa e todos os 12 modelos Prisma verificados.'
        : `Ligação PostgreSQL activa (${matchedCount}/${EXPECTED_TABLES.length} tabelas aplicadas). Execute npm run db:push.`,
    };
  } catch (error: unknown) {
    const latencyMs = Math.round(performance.now() - startedAt);
    const rawCode =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code ?? '')
        : '';

    console.error('[FlowMenu DB Probe] Falha ao consultar PostgreSQL:', rawCode || 'CONNECTION_ERROR');

    return {
      configured: true,
      state: 'error',
      latencyMs,
      schemaReady: false,
      tableCount: 0,
      message: 'Não foi possível estabelecer ligação ao servidor PostgreSQL. Verifique DATABASE_URL, SSL e conectividade de rede.',
    };
  }
}
