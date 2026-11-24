import { randomBytes } from 'node:crypto';
import { z } from 'zod';

declare global {
  var _flowmenuJwtSecret: string | undefined;
}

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
}

export function getJwtSecret(): string {
  const configured = process.env.JWT_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  if (!globalThis._flowmenuJwtSecret) {
    globalThis._flowmenuJwtSecret = randomBytes(32).toString('hex');
  }
  return globalThis._flowmenuJwtSecret;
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

  const vercelProdOrigin = normalizeOriginHost(rawEnv.VERCEL_PROJECT_PRODUCTION_URL);
  const vercelPreviewOrigin = normalizeOriginHost(rawEnv.VERCEL_URL);
  const vercelBranchOrigin = normalizeOriginHost(rawEnv.VERCEL_BRANCH_URL);

  const appUrl =
    (rawEnv.APP_URL && rawEnv.APP_URL.trim()) ||
    vercelProdOrigin ||
    vercelPreviewOrigin ||
    `http://localhost:${port}`;

  const defaultCorsOrigins = Array.from(
    new Set(
      [appUrl, vercelProdOrigin, vercelPreviewOrigin, vercelBranchOrigin].filter(
        (v): v is string => Boolean(v),
      ),
    ),
  ).join(',');

  const corsOrigin = (rawEnv.CORS_ORIGIN && rawEnv.CORS_ORIGIN.trim()) || defaultCorsOrigins;

  const rawDbUrl = rawEnv.DATABASE_URL?.trim() ?? '';
  const rawDirectUrl = rawEnv.DIRECT_URL?.trim() ?? '';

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
  };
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

