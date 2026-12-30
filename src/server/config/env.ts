import { createHmac, randomBytes } from 'node:crypto';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import { z } from 'zod';
import { logServerWarn } from '../security/logger.ts';

declare global {
  var _flowmenuJwtSecret: string | undefined;
  var _flowmenuJwtSecretPromise: Promise<string> | undefined;
}

const JWT_CONFIG_KEY = 'jwt_signing_secret';

const postgresUrlSchema = z
  .string()
  .trim()
  .refine(
    (value) => value.startsWith('postgresql://') || value.startsWith('postgres://'),
    'DATABASE_URL deve iniciar com postgresql:// ou postgres://',
  )
  .refine(
    (value) => !value.includes('USER:PASSWORD@HOST'),
    'DATABASE_URL ainda contém valores de exemplo do .env.example',
  );

export interface ServerEnvConfig {
  nodeEnv: 'development' | 'production' | 'test';
  port: number;
  appUrl: string;
  corsOrigin: string;
  databaseUrl: string | null;
  directUrl: string | null;
  databaseConfigured: boolean;
  databaseValidationMessage: string | null;
  googleClientId: string | null;
  googleRedirectUri: string | null;
  googleAuthConfigured: boolean;
  demoAccountsEnabled: boolean;
  allowDevOrigins: boolean;
}

export function deriveJwtSecretFromEnv(rawSecret: string | undefined): string | null {
  const configured = rawSecret?.trim();
  if (!configured) {
    return null;
  }
  if (configured.length >= 16) {
    return configured;
  }
  // Deterministically stretch shorter user-supplied secrets to a 256-bit key
  // in non-production environments so local dev/test containers share a stable key.
  return createHmac('sha256', 'flowmenu-jwt-kdf-v1').update(configured).digest('hex');
}

function assertProductionJwtSecretStrength(rawSecret: string | undefined): string | null {
  const configured = rawSecret?.trim();
  if (!configured) {
    return null;
  }
  if (configured.length < 32) {
    throw new Error(
      'JWT_SECRET em produção deve ter pelo menos 32 caracteres aleatórios de elevada entropia.',
    );
  }
  return configured;
}

export function getJwtSecret(): string {
  const isProduction = process.env.NODE_ENV === 'production';
  if (isProduction) {
    const prodSecret = assertProductionJwtSecretStrength(process.env.JWT_SECRET);
    if (prodSecret) {
      return prodSecret;
    }
    throw new Error('JWT_SECRET obrigatório em produção.');
  }

  const fromEnv = deriveJwtSecretFromEnv(process.env.JWT_SECRET);
  if (fromEnv) {
    return fromEnv;
  }
  if (!globalThis._flowmenuJwtSecret) {
    globalThis._flowmenuJwtSecret = randomBytes(32).toString('hex');
  }
  return globalThis._flowmenuJwtSecret;
}

async function loadOrProvisionDbJwtSecret(prisma: PrismaClient): Promise<string> {
  const generatedCandidate = randomBytes(32).toString('hex');

  const tryReadOrInsert = async (): Promise<string> => {
    await prisma.$executeRaw`
      INSERT INTO "system_configs" ("key", "value", "updated_at")
      VALUES (${JWT_CONFIG_KEY}, ${generatedCandidate}, CURRENT_TIMESTAMP)
      ON CONFLICT ("key") DO NOTHING
    `;
    const rows = await prisma.$queryRaw<Array<{ value: string }>>`
      SELECT "value" FROM "system_configs" WHERE "key" = ${JWT_CONFIG_KEY} LIMIT 1
    `;
    const persisted = rows[0]?.value?.trim();
    if (persisted && persisted.length >= 32) {
      return persisted;
    }
    return generatedCandidate;
  };

  try {
    return await tryReadOrInsert();
  } catch (err) {
    if (process.env.NODE_ENV === 'production') {
      throw err;
    }
    // Auto-heal in non-production if system_configs table was not yet pushed.
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "system_configs" (
        "key" TEXT NOT NULL,
        "value" TEXT NOT NULL,
        "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "system_configs_pkey" PRIMARY KEY ("key")
      )
    `);
    return await tryReadOrInsert();
  }
}

export async function resolveJwtSecret(prisma?: PrismaClient): Promise<string> {
  const env = parseServerEnv(process.env);
  if (env.nodeEnv === 'production') {
    const prodSecret = assertProductionJwtSecretStrength(process.env.JWT_SECRET);
    if (prodSecret) {
      return prodSecret;
    }
  } else {
    const fromEnv = deriveJwtSecretFromEnv(process.env.JWT_SECRET);
    if (fromEnv) {
      return fromEnv;
    }
  }

  if (globalThis._flowmenuJwtSecret) {
    return globalThis._flowmenuJwtSecret;
  }

  if (!prisma || !env.databaseConfigured) {
    if (env.nodeEnv === 'production') {
      throw new Error(
        'JWT_SECRET não configurado e base de dados indisponível para chave persistente em produção.',
      );
    }
    return getJwtSecret();
  }

  if (!globalThis._flowmenuJwtSecretPromise) {
    globalThis._flowmenuJwtSecretPromise = loadOrProvisionDbJwtSecret(prisma)
      .then((secret) => {
        globalThis._flowmenuJwtSecret = secret;
        return secret;
      })
      .catch((error: unknown) => {
        globalThis._flowmenuJwtSecretPromise = undefined;
        logServerWarn('jwt_secret_resolve', error);
        if (env.nodeEnv === 'production') {
          throw error;
        }
        return getJwtSecret();
      });
  }

  return globalThis._flowmenuJwtSecretPromise;
}

function normalizeOriginHost(hostOrUrl: string | undefined): string | null {
  const trimmed = hostOrUrl?.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

export function parseServerEnv(rawEnv: Record<string, string | undefined>): ServerEnvConfig {
  const nodeEnvRaw = rawEnv.NODE_ENV;
  const nodeEnv: ServerEnvConfig['nodeEnv'] =
    nodeEnvRaw === 'production' || nodeEnvRaw === 'test' ? nodeEnvRaw : 'development';

  const parsedPort = Number.parseInt(rawEnv.PORT ?? '3000', 10);
  const port = Number.isFinite(parsedPort) && parsedPort > 0 && parsedPort < 65536 ? parsedPort : 3000;

  const vercelEnv = (rawEnv.VERCEL_ENV ?? '').trim().toLowerCase();
  const explicitAppUrl = cleanOptionalEnvValue(rawEnv.APP_URL);
  const explicitCorsOrigin = cleanOptionalEnvValue(rawEnv.CORS_ORIGIN);

  const vercelProdOrigin = normalizeOriginHost(rawEnv.VERCEL_PROJECT_PRODUCTION_URL);
  const vercelPreviewOrigin = normalizeOriginHost(rawEnv.VERCEL_URL);
  const vercelBranchOrigin = normalizeOriginHost(rawEnv.VERCEL_BRANCH_URL);

  const appUrl =
    explicitAppUrl ||
    vercelProdOrigin ||
    (vercelEnv !== 'preview' ? vercelPreviewOrigin : null) ||
    `http://localhost:${port}`;

  // Do NOT trust ephemeral VERCEL_URL / VERCEL_BRANCH_URL when APP_URL or CORS_ORIGIN is explicitly configured,
  // nor inside Vercel Preview environments where a fixed Staging domain must be explicitly configured.
  const defaultCorsOrigins = explicitAppUrl
    ? Array.from(
        new Set(
          [
            explicitAppUrl,
            ...(vercelEnv === 'production' ? [vercelProdOrigin] : []),
          ].filter((v): v is string => Boolean(v)),
        ),
      ).join(',')
    : vercelEnv === 'preview'
      ? [vercelProdOrigin].filter((v): v is string => Boolean(v)).join(',')
      : Array.from(
          new Set(
            [appUrl, vercelProdOrigin, vercelPreviewOrigin, vercelBranchOrigin].filter(
              (v): v is string => Boolean(v),
            ),
          ),
        ).join(',');

  const corsOrigin = explicitCorsOrigin || defaultCorsOrigins;

  const rawDbUrl = rawEnv.DATABASE_URL?.trim() ?? '';
  const rawDirectUrl = rawEnv.DIRECT_URL?.trim() ?? '';
  const googleClientId = cleanOptionalEnvValue(rawEnv.GOOGLE_CLIENT_ID);
  const googleRedirectUri = cleanOptionalEnvValue(rawEnv.GOOGLE_OAUTH_REDIRECT_URI);
  const googleAuthConfigured = Boolean(googleClientId);

  const explicitDemoFlag = (rawEnv.ENABLE_DEMO_ACCOUNTS ?? '').trim().toLowerCase();
  // Production is an unconditional deny: a misconfigured or stale env var must
  // never enable demo logins (and their seed routine) against the live database.
  const demoAccountsEnabled =
    vercelEnv === 'production'
      ? false
      : explicitDemoFlag === 'true'
        ? true
        : explicitDemoFlag === 'false'
          ? false
          : nodeEnv !== 'production' || vercelEnv === 'preview';

  const explicitDevOrigins = (rawEnv.ALLOW_DEV_ORIGINS ?? '').trim().toLowerCase();
  const allowDevOrigins =
    explicitDevOrigins === 'true'
      ? true
      : explicitDevOrigins === 'false'
        ? false
        : nodeEnv === 'development' && vercelEnv !== 'production' && vercelEnv !== 'preview';

  if (!rawDbUrl) {
    return {
      nodeEnv,
      port,
      appUrl,
      corsOrigin,
      databaseUrl: null,
      directUrl: null,
      databaseConfigured: false,
      databaseValidationMessage: 'DATABASE_URL não configurada no ambiente do servidor.',
      googleClientId,
      googleRedirectUri,
      googleAuthConfigured,
      demoAccountsEnabled,
      allowDevOrigins,
    };
  }

  const dbCheck = postgresUrlSchema.safeParse(rawDbUrl);
  if (!dbCheck.success) {
    return {
      nodeEnv,
      port,
      appUrl,
      corsOrigin,
      databaseUrl: null,
      directUrl: null,
      databaseConfigured: false,
      databaseValidationMessage: dbCheck.error.issues[0]?.message ?? 'DATABASE_URL inválida.',
      googleClientId,
      googleRedirectUri,
      googleAuthConfigured,
      demoAccountsEnabled,
      allowDevOrigins,
    };
  }

  return {
    nodeEnv,
    port,
    appUrl,
    corsOrigin,
    databaseUrl: dbCheck.data,
    directUrl: rawDirectUrl || dbCheck.data,
    databaseConfigured: true,
    databaseValidationMessage: null,
    googleClientId,
    googleRedirectUri,
    googleAuthConfigured,
    demoAccountsEnabled,
    allowDevOrigins,
  };
}

export function resolveAllowedOrigins(
  rawEnv: Record<string, string | undefined> = process.env,
  parsedEnv?: ServerEnvConfig,
): string[] {
  const env = parsedEnv ?? parseServerEnv(rawEnv);
  const explicitCors = cleanOptionalEnvValue(rawEnv.CORS_ORIGIN);
  const explicitAppUrl = cleanOptionalEnvValue(rawEnv.APP_URL);
  const candidates: string[] = [];

  for (const item of env.corsOrigin.split(',')) {
    const trimmed = item.trim();
    if (trimmed) candidates.push(trimmed);
  }

  if (explicitAppUrl) {
    candidates.push(explicitAppUrl);
  } else if (!explicitCors) {
    candidates.push(env.appUrl);
  }

  if (env.googleRedirectUri) {
    candidates.push(env.googleRedirectUri);
  }

  const normalized = new Set<string>();
  for (const entry of candidates) {
    try {
      const parsed = new URL(entry);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        normalized.add(parsed.origin);
      }
    } catch {
      // Ignore malformed origin entries
    }
  }
  return Array.from(normalized);
}

export interface PilotBillingInfo {
  configured: boolean;
  bankName: string | null;
  iban: string | null;
  accountHolder: string | null;
  multicaixaPhone: string | null;
  supportWhatsapp: string | null;
}

function cleanOptionalEnvValue(value: string | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : null;
}

export function getPilotBillingInfo(
  rawEnv: Record<string, string | undefined> = process.env,
): PilotBillingInfo {
  const bankName = cleanOptionalEnvValue(rawEnv.FLOWBUSINESS_PAYMENT_BANK);
  const iban = cleanOptionalEnvValue(rawEnv.FLOWBUSINESS_PAYMENT_IBAN);
  const accountHolder = cleanOptionalEnvValue(rawEnv.FLOWBUSINESS_PAYMENT_HOLDER);
  const multicaixaPhone = cleanOptionalEnvValue(rawEnv.FLOWBUSINESS_MULTICAIXA_PHONE);
  const supportWhatsapp = cleanOptionalEnvValue(rawEnv.FLOWBUSINESS_SUPPORT_WHATSAPP);

  const configured = Boolean(iban || multicaixaPhone || supportWhatsapp);

  return {
    configured,
    bankName,
    iban,
    accountHolder,
    multicaixaPhone,
    supportWhatsapp,
  };
}

