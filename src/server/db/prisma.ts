import { neonConfig } from '@neondatabase/serverless';
import { PrismaNeon } from '@prisma/adapter-neon';
import { PrismaPg } from '@prisma/adapter-pg';
import ws from 'ws';
import { PrismaClient } from '../../generated/prisma/client.ts';
import type { DatabaseProbe } from '../../shared/health.ts';
import { parseServerEnv } from '../config/env.ts';
import { logServerError, logServerWarn } from '../security/logger.ts';

// Prisma 7's ESM generated client sets globalThis.__dirname, breaking ESM tooling (e.g. vite-plugin-pwa).
delete (globalThis as Record<string, unknown>).__dirname;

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
  'user_sessions',
  'system_configs',
  'revoked_tokens',
  'order_notifications',
  'system_notifications',
  'table_calls',
  'loyalty_cards',
  'reviews',
  'favorite_restaurants',
  'favorite_products',
  'customer_addresses',
  'renewal_requests',
  'rate_limit_buckets',
  'audit_logs',
  'commercial_diagnostic_leads',
  'password_reset_tokens',
] as const;

const TRANSIENT_CONNECTION_PATTERNS = [
  'kind: Closed',
  'kind: closed',
  'Server has closed the connection',
  'Connection terminated unexpectedly',
  'Connection terminated due to connection timeout',
  'Client has encountered a connection error',
  'WebSocket is not open',
  'ConnectionReset',
  'ECONNRESET',
  'ETIMEDOUT',
  'terminating connection due to administrator command',
  "Can't reach database server",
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

export function isNeonDatabaseUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.hostname.trim().toLowerCase().endsWith('.neon.tech');
  } catch {
    return false;
  }
}

export function resolvePoolParameters(isServerless: boolean): {
  max: number;
  connectionTimeoutMillis: number;
  idleTimeoutMillis: number;
  allowExitOnIdle: boolean;
} {
  return {
    max: isServerless ? 5 : 10,
    connectionTimeoutMillis: 15_000,
    idleTimeoutMillis: isServerless ? 10_000 : 30_000,
    allowExitOnIdle: isServerless,
  };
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

export function summarizePrismaEventMessage(
  rawMessage: string,
  nodeEnv: string = process.env.NODE_ENV ?? 'development',
): string {
  const codeMatch = rawMessage.match(/Code:\s*`?([A-Z0-9]{4,8})`?/i) ?? rawMessage.match(/\b(P\d{4})\b/);
  const sqlStateOrCode = codeMatch?.[1] ?? null;

  if (nodeEnv === 'production') {
    return sqlStateOrCode ? `DATABASE_QUERY_ERROR (${sqlStateOrCode})` : 'DATABASE_QUERY_ERROR';
  }

  const cleaned = rawMessage
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/Invalid\s+`?prisma\.[^`]+`?\s+invocation\s+in\s+[^\s]+[\s\S]*?(?=(?:Code:|Message:|The\s+(?:column|table|relation)|Unique constraint|Foreign key constraint|$))/gi, '')
    .replace(/(?:\/(?:app|Users|home|var|srv|opt|etc|tmp|usr)\/[^\s:'")]+|[A-Za-z]:\\[^\s:'")]+)/g, '[PATH_REDACTED]')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (sqlStateOrCode && !cleaned.includes(sqlStateOrCode)) {
    return `DATABASE_QUERY_ERROR (${sqlStateOrCode}): ${cleaned}`.slice(0, 180);
  }
  return (cleaned || 'DATABASE_QUERY_ERROR').slice(0, 180);
}

export function createDatabaseAdapter(
  rawConnectionString: string,
  nodeEnv: string = process.env.NODE_ENV ?? 'development',
): PrismaNeon | PrismaPg {
  const connectionString = enhancePostgresUrlForPool(rawConnectionString);
  const isServerless =
    process.env.VERCEL === '1' || Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME);
  const poolParams = resolvePoolParameters(isServerless);

  const onPoolError = (err: Error) => {
    if (!isTransientConnectionClosedError(err)) {
      logServerWarn('db_pool_error', summarizePrismaEventMessage(err.message, nodeEnv));
    }
  };

  const onConnectionError = (err: Error) => {
    if (!isTransientConnectionClosedError(err)) {
      logServerWarn('db_connection_error', summarizePrismaEventMessage(err.message, nodeEnv));
    }
  };

  if (isNeonDatabaseUrl(connectionString)) {
    // Interactive transactions ($transaction), FOR UPDATE, and pg_advisory_xact_lock
    // require session-capable WebSocket pooling rather than stateless HTTP queries.
    neonConfig.webSocketConstructor = ws;
    return new PrismaNeon(
      {
        connectionString,
        ...poolParams,
      },
      {
        onPoolError,
        onConnectionError,
      },
    );
  }

  return new PrismaPg(
    {
      connectionString,
      ...poolParams,
    },
    {
      onPoolError,
      onConnectionError,
    },
  );
}

function buildResilientPrismaClient(): PrismaClient {
  const env = parseServerEnv(process.env);
  if (!env.databaseUrl) {
    throw new Error(
      env.databaseValidationMessage ??
        'DATABASE_URL não configurada para inicializar o adaptador Prisma 7.',
    );
  }

  const adapter = createDatabaseAdapter(env.databaseUrl, env.nodeEnv);

  const baseClient = new PrismaClient({
    adapter,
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
    logServerError('db_prisma_error', summarizePrismaEventMessage(event.message, env.nodeEnv));
  });

  baseClient.$on('warn', (event) => {
    if (!isTransientConnectionClosedError(event.message)) {
      logServerWarn('db_prisma_warn', summarizePrismaEventMessage(event.message, env.nodeEnv));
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

export async function disconnectPrismaClient(): Promise<void> {
  const activeClient = globalThis._flowmenuPrisma;
  globalThis._flowmenuPrisma = undefined;
  if (activeClient) {
    await activeClient.$disconnect().catch(() => {});
  }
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
      expectedTableCount: EXPECTED_TABLES.length,
      message: env.databaseValidationMessage ?? 'DATABASE_URL não configurada.',
    };
  }

  const startedAt = performance.now();

  const runProbeQuery = async (prisma: PrismaClient) => {
    await prisma.$queryRaw`SELECT 1`;
    return prisma.$queryRaw<Array<{ table_name: string }>>`
      SELECT table_name::text AS table_name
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
    const isProduction = env.nodeEnv === 'production';

    return {
      configured: true,
      state: 'connected',
      latencyMs,
      schemaReady,
      tableCount: matchedCount,
      expectedTableCount: EXPECTED_TABLES.length,
      message: schemaReady
        ? `Ligação PostgreSQL activa e todos os ${EXPECTED_TABLES.length} modelos verificados.`
        : isProduction
          ? `Ligação PostgreSQL activa (${matchedCount}/${EXPECTED_TABLES.length} tabelas aplicadas). Migração de base de dados pendente.`
          : `Ligação PostgreSQL activa (${matchedCount}/${EXPECTED_TABLES.length} tabelas aplicadas). Execute npm run db:migrate.`,
    };
  } catch (error: unknown) {
    const latencyMs = Math.round(performance.now() - startedAt);
    const rawCode =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code ?? '')
        : '';

    logServerError('db_probe', rawCode || 'CONNECTION_ERROR');

    return {
      configured: true,
      state: 'error',
      latencyMs,
      schemaReady: false,
      tableCount: 0,
      expectedTableCount: EXPECTED_TABLES.length,
      message:
        env.nodeEnv === 'production'
          ? 'Ligação ao servidor PostgreSQL temporariamente indisponível.'
          : 'Não foi possível estabelecer ligação ao servidor PostgreSQL. Verifique DATABASE_URL, SSL e conectividade de rede.',
    };
  }
}
