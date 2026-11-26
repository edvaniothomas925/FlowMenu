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

const TRANSIENT_CONNECTION_PATTERNS = [
  'kind: Closed',
  'kind: closed',
  'Server has closed the connection',
  'ConnectionReset',
  'ECONNRESET',
  'ETIMEDOUT',
  'terminating connection due to administrator command',
  'Can\'t reach database server',
] as const;

const TRANSIENT_PRISMA_CODES = new Set(['P1001', 'P1017', 'P2024']);

export function isTransientConnectionClosedError(errorOrMessage: unknown): boolean {
  if (typeof errorOrMessage === 'string') {
    return TRANSIENT_CONNECTION_PATTERNS.some((pattern) => errorOrMessage.includes(pattern));
  }

  if (typeof errorOrMessage === 'object' && errorOrMessage !== null) {
    const record = errorOrMessage as { code?: unknown; message?: unknown };
    if (typeof record.code === 'string' && TRANSIENT_PRISMA_CODES.has(record.code)) {
      return true;
    }
    if (typeof record.message === 'string') {
      return TRANSIENT_CONNECTION_PATTERNS.some((pattern) =>
        (record.message as string).includes(pattern),
      );
    }
  }

  return false;
}

export function enhancePostgresUrlForPool(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return rawUrl;

  try {
    const parsed = new URL(trimmed);
    if (!parsed.searchParams.has('connect_timeout')) {
      parsed.searchParams.set('connect_timeout', '15');
    }
    if (!parsed.searchParams.has('pool_timeout')) {
      parsed.searchParams.set('pool_timeout', '15');
    }
    if (process.env.VERCEL === '1' && !parsed.searchParams.has('connection_limit')) {
      parsed.searchParams.set('connection_limit', '5');
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

function buildResilientPrismaClient(): PrismaClient {
  const env = parseServerEnv(process.env);
  const datasourceUrl = env.databaseUrl ? enhancePostgresUrlForPool(env.databaseUrl) : undefined;

  const baseClient = new PrismaClient({
    ...(datasourceUrl ? { datasourceUrl } : {}),
    log: [
      { emit: 'event', level: 'error' },
      { emit: 'event', level: 'warn' },
    ],
  });

  baseClient.$on('error', (event) => {
    if (isTransientConnectionClosedError(event.message)) {
      void baseClient.$connect().catch(() => {});
      return;
    }
    console.error('[FlowMenu DB Error]', event.message);
  });

  baseClient.$on('warn', (event) => {
    if (process.env.NODE_ENV === 'development' && !isTransientConnectionClosedError(event.message)) {
      console.warn('[FlowMenu DB Warn]', event.message);
    }
  });

  const resilientClient = baseClient.$extends({
    query: {
      $allModels: {
        async $allOperations({ args, query }) {
          try {
            return await query(args);
          } catch (error: unknown) {
            if (!isTransientConnectionClosedError(error)) {
              throw error;
            }
            await baseClient.$connect().catch(() => {});
            return await query(args);
          }
        },
      },
    },
  });

  return resilientClient as unknown as PrismaClient;
}

export function getPrismaClient(): PrismaClient {
  if (!globalThis._flowmenuPrisma) {
    globalThis._flowmenuPrisma = buildResilientPrismaClient();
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

  const runProbeQuery = async (prisma: PrismaClient) => {
    await prisma.$queryRaw`SELECT 1`;
    return prisma.$queryRaw<Array<{ table_name: string }>>`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
    `;
  };

  try {
    const prisma = getPrismaClient();
    let rows: Array<{ table_name: string }>;
    try {
      rows = await runProbeQuery(prisma);
    } catch (firstErr: unknown) {
      if (!isTransientConnectionClosedError(firstErr)) {
        throw firstErr;
      }
      await prisma.$connect().catch(() => {});
      rows = await runProbeQuery(prisma);
    }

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
