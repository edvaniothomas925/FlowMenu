import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

const VALID_TARGET_ENVS = new Set(['development', 'staging', 'production']);
const SAFE_SSL_MODES = new Set(['require', 'verify-ca', 'verify-full']);

export function sanitizeDatabaseDiagnostics(rawText) {
  return String(rawText ?? '')
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, 'postgresql://[REDACTED]')
    .replace(/(?:password|secret|token|apikey|api_key)\s*[:=]\s*[^\s,;]+/gi, '[REDACTED]')
    .slice(0, 400);
}

export function extractNeonEndpointId(hostname) {
  const cleanHost = String(hostname || '').trim().toLowerCase();
  if (!cleanHost) return null;
  const match = cleanHost.match(/^(ep-[a-z0-9-]+?)(?:-pooler)?(?:\.c-\d+)?\./i);
  if (match && cleanHost.endsWith('.neon.tech')) {
    return match[1].toLowerCase();
  }
  return null;
}

export function parsePgTargetMetadata(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (
    !trimmed ||
    (!trimmed.startsWith('postgresql://') && !trimmed.startsWith('postgres://')) ||
    trimmed.includes('USER:PASSWORD@HOST')
  ) {
    return null;
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  const host = parsed.hostname.trim().toLowerCase();
  const databaseName = parsed.pathname.replace(/^\/+/, '').trim();
  if (!host || !databaseName) {
    return null;
  }

  const isLocalhost = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  const sslMode = (parsed.searchParams.get('sslmode') || '').trim().toLowerCase() || null;
  const neonEndpointId = extractNeonEndpointId(host);

  return {
    host,
    databaseName,
    sslMode,
    isLocalhost,
    neonEndpointId,
    endpointKey: neonEndpointId || host,
  };
}

export function resolveSyncDatabaseUrl(rawEnv = process.env) {
  const dbUrl = (rawEnv.DATABASE_URL || '').trim();
  const directUrl = (rawEnv.DIRECT_URL || '').trim();

  const candidate = directUrl || dbUrl;
  if (
    !candidate ||
    (!candidate.startsWith('postgresql://') && !candidate.startsWith('postgres://')) ||
    candidate.includes('USER:PASSWORD@HOST')
  ) {
    return null;
  }
  return candidate;
}

export function evaluateMigrationExecutionPolicy(rawEnv = process.env, options = {}) {
  const controlledCli = Boolean(options.controlledCli);
  const vercelEnv = (rawEnv.VERCEL_ENV || '').trim().toLowerCase();
  const nodeEnv = (rawEnv.NODE_ENV || '').trim().toLowerCase();
  const targetEnv = (rawEnv.FLOWMENU_TARGET_ENV || '').trim().toLowerCase();

  if ((rawEnv.ALLOW_DB_PUSH_FALLBACK || '').trim().toLowerCase() === 'true') {
    return {
      allowed: false,
      abort: true,
      targetEnv: null,
      reason:
        'ALLOW_DB_PUSH_FALLBACK está bloqueado por política de segurança. Use apenas migrations formais controladas.',
    };
  }

  if (vercelEnv === 'preview') {
    return {
      allowed: false,
      abort: false,
      targetEnv: null,
      reason:
        'Ambiente Preview detectado (VERCEL_ENV=preview): execução automática de migrations ou db push bloqueada.',
    };
  }

  if (nodeEnv === 'test') {
    return {
      allowed: false,
      abort: false,
      targetEnv: null,
      reason: 'Execução de migrations ignorada em NODE_ENV=test.',
    };
  }

  const explicitMigrateOptIn =
    (rawEnv.ALLOW_EXPLICIT_DB_MIGRATE || '').trim().toLowerCase() === 'true';

  if (!controlledCli && !explicitMigrateOptIn) {
    return {
      allowed: false,
      abort: false,
      targetEnv: null,
      reason:
        'Sincronização automática no build desactivada (fail-closed). Execute npm run db:migrate:controlled no ambiente autorizado.',
    };
  }

  if (!VALID_TARGET_ENVS.has(targetEnv)) {
    return {
      allowed: false,
      abort: true,
      targetEnv: null,
      reason:
        'FLOWMENU_TARGET_ENV obrigatório (development, staging ou production) para executar migrações controladas.',
    };
  }

  if (vercelEnv === 'production' && targetEnv !== 'production') {
    return {
      allowed: false,
      abort: true,
      targetEnv: null,
      reason:
        'Conflito de segurança: VERCEL_ENV=production incompatível com FLOWMENU_TARGET_ENV diferente de production.',
    };
  }

  return {
    allowed: true,
    abort: false,
    targetEnv,
    reason: `Política de migração autorizada para o ambiente "${targetEnv}".`,
  };
}

export function shouldSyncDatabase(rawEnv = process.env) {
  return evaluateMigrationExecutionPolicy(rawEnv, { controlledCli: false }).allowed;
}

function matchesExpectedHostOrEndpoint(targetMeta, expectedRaw) {
  const expected = String(expectedRaw || '').trim().toLowerCase();
  if (!expected) return false;
  if (targetMeta.host === expected) return true;
  if (targetMeta.neonEndpointId && targetMeta.neonEndpointId === expected) return true;
  const expectedEndpointId = extractNeonEndpointId(expected);
  if (expectedEndpointId && targetMeta.neonEndpointId === expectedEndpointId) return true;
  return false;
}

export async function verifyNeonBranchViaApi(rawEnv, directMeta) {
  const apiKey = (rawEnv.NEON_API_KEY || '').trim();
  const projectId = (rawEnv.NEON_PROJECT_ID || '').trim();
  const expectedBranchName = (rawEnv.EXPECTED_NEON_BRANCH_NAME || '').trim();
  const expectedBranchId = (rawEnv.EXPECTED_NEON_BRANCH_ID || '').trim();
  const targetEnv = (rawEnv.FLOWMENU_TARGET_ENV || '').trim().toLowerCase();

  if (!apiKey && !projectId && !expectedBranchName && !expectedBranchId) {
    return { verified: false, skipped: true, reason: 'Neon API metadata não configurada.' };
  }

  if (!apiKey || !projectId || (!expectedBranchName && !expectedBranchId)) {
    throw new Error(
      'Configuração parcial da API Neon detectada: defina NEON_API_KEY, NEON_PROJECT_ID e EXPECTED_NEON_BRANCH_NAME/ID.',
    );
  }

  const headers = {
    Authorization: `Bearer ${apiKey}`,
    Accept: 'application/json',
  };

  const branchesRes = await fetch(
    `https://console.neon.tech/api/v2/projects/${encodeURIComponent(projectId)}/branches`,
    { headers },
  );
  if (!branchesRes.ok) {
    throw new Error(`Falha ao validar branch na API Neon (HTTP ${branchesRes.status}).`);
  }
  const branchesData = await branchesRes.json();
  const branches = Array.isArray(branchesData?.branches) ? branchesData.branches : [];
  const matchedBranch = branches.find((branch) => {
    if (expectedBranchId && branch.id !== expectedBranchId) return false;
    if (expectedBranchName && branch.name !== expectedBranchName) return false;
    return true;
  });

  if (!matchedBranch) {
    throw new Error('Branch Neon esperada não encontrada no projecto configurado.');
  }

  if (
    targetEnv === 'staging' &&
    matchedBranch.default === true &&
    (rawEnv.ALLOW_DEFAULT_NEON_BRANCH || '').trim().toLowerCase() !== 'true'
  ) {
    throw new Error(
      'Protecção anti-produção: staging não pode apontar para a branch default/principal do Neon.',
    );
  }

  const endpointsRes = await fetch(
    `https://console.neon.tech/api/v2/projects/${encodeURIComponent(projectId)}/branches/${encodeURIComponent(matchedBranch.id)}/endpoints`,
    { headers },
  );
  if (!endpointsRes.ok) {
    throw new Error(`Falha ao validar endpoint Neon (HTTP ${endpointsRes.status}).`);
  }
  const endpointsData = await endpointsRes.json();
  const endpoints = Array.isArray(endpointsData?.endpoints) ? endpointsData.endpoints : [];
  const matchesEndpoint = endpoints.some((ep) => {
    const epHost = String(ep?.host || '').trim().toLowerCase();
    const epId = String(ep?.id || '').trim().toLowerCase();
    return (
      (epHost && matchesExpectedHostOrEndpoint(directMeta, epHost)) ||
      (epId && directMeta.neonEndpointId === epId)
    );
  });

  if (!matchesEndpoint) {
    throw new Error(
      'Incompatibilidade crítica: DIRECT_URL não pertence ao endpoint da branch Neon esperada.',
    );
  }

  return {
    verified: true,
    skipped: false,
    branchId: matchedBranch.id,
    branchName: matchedBranch.name,
  };
}

async function defaultProbeDatabaseIdentity(directUrl) {
  const [{ PrismaClient }, { PrismaNeon }, { PrismaPg }, { neonConfig }, wsMod] =
    await Promise.all([
      import('../src/generated/prisma/client.ts'),
      import('@prisma/adapter-neon'),
      import('@prisma/adapter-pg'),
      import('@neondatabase/serverless'),
      import('ws'),
    ]);

  let isNeonHost = false;
  try {
    isNeonHost = new URL(directUrl).hostname.trim().toLowerCase().endsWith('.neon.tech');
  } catch {
    isNeonHost = false;
  }

  let adapter;
  if (isNeonHost) {
    neonConfig.webSocketConstructor = wsMod.default ?? wsMod;
    adapter = new PrismaNeon({
      connectionString: directUrl,
      max: 1,
      connectionTimeoutMillis: 15_000,
      idleTimeoutMillis: 5_000,
      allowExitOnIdle: true,
    });
  } else {
    adapter = new PrismaPg({
      connectionString: directUrl,
      max: 1,
      connectionTimeoutMillis: 15_000,
      idleTimeoutMillis: 5_000,
      allowExitOnIdle: true,
    });
  }

  const prisma = new PrismaClient({ adapter });
  try {
    const dbRows = await prisma.$queryRaw`SELECT current_database()::text AS db_name`;
    const dbName = Array.isArray(dbRows) ? String(dbRows[0]?.db_name || '').trim() : '';

    let envMarker = null;
    try {
      const markerRows = await prisma.$queryRaw`
        SELECT "value" FROM "system_configs" WHERE "key" = 'flowmenu_db_env' LIMIT 1
      `;
      if (Array.isArray(markerRows) && markerRows[0]?.value) {
        envMarker = String(markerRows[0].value).trim().toLowerCase();
      }
    } catch {
      // system_configs pode ainda não existir numa base de dados nova antes da 1ª migração
    }

    return { dbName, envMarker };
  } finally {
    await prisma.$disconnect().catch(() => {});
  }
}

export async function verifyDatabaseTargetIdentity(
  rawEnv = process.env,
  options = {},
) {
  const targetEnv = (rawEnv.FLOWMENU_TARGET_ENV || '').trim().toLowerCase();
  if (!VALID_TARGET_ENVS.has(targetEnv)) {
    throw new Error(
      'FLOWMENU_TARGET_ENV inválido ou ausente. Abortado por segurança fail-closed.',
    );
  }

  const dbMeta = parsePgTargetMetadata(rawEnv.DATABASE_URL);
  const directMeta = parsePgTargetMetadata(rawEnv.DIRECT_URL);

  if (!dbMeta || !directMeta) {
    throw new Error(
      'DATABASE_URL e DIRECT_URL válidas são obrigatórias para verificar a identidade da base de dados.',
    );
  }

  if (!dbMeta.isLocalhost && !SAFE_SSL_MODES.has(dbMeta.sslMode || '')) {
    throw new Error('DATABASE_URL remota exige sslmode=require (ou superior).');
  }
  if (!directMeta.isLocalhost && !SAFE_SSL_MODES.has(directMeta.sslMode || '')) {
    throw new Error('DIRECT_URL remota exige sslmode=require (ou superior).');
  }

  if (dbMeta.databaseName !== directMeta.databaseName || dbMeta.endpointKey !== directMeta.endpointKey) {
    throw new Error(
      'Split-brain detectado: DATABASE_URL e DIRECT_URL apontam para bases ou endpoints Neon distintos.',
    );
  }

  const expectedDbName = (rawEnv.EXPECTED_DB_NAME || '').trim();
  const expectedNeonHost = (rawEnv.EXPECTED_NEON_HOST || '').trim();
  if (!expectedDbName || !expectedNeonHost) {
    throw new Error(
      'Identidade da base de dados não confirmada: defina EXPECTED_NEON_HOST e EXPECTED_DB_NAME antes de migrar.',
    );
  }

  if (directMeta.databaseName !== expectedDbName) {
    throw new Error(
      'Nome da base de dados em DIRECT_URL não corresponde a EXPECTED_DB_NAME.',
    );
  }

  if (!matchesExpectedHostOrEndpoint(directMeta, expectedNeonHost)) {
    throw new Error(
      'Endpoint/host da base de dados não corresponde a EXPECTED_NEON_HOST.',
    );
  }

  const productionGuardHost = (rawEnv.PRODUCTION_NEON_HOST || '').trim();
  if (
    targetEnv !== 'production' &&
    productionGuardHost &&
    (matchesExpectedHostOrEndpoint(directMeta, productionGuardHost) ||
      matchesExpectedHostOrEndpoint(dbMeta, productionGuardHost))
  ) {
    throw new Error(
      'BLOQUEIO CRÍTICO: Tentativa de apontar ambiente não-produção para o endpoint de produção.',
    );
  }

  const neonApiCheck = options.skipNeonApi
    ? { verified: false, skipped: true }
    : await verifyNeonBranchViaApi(rawEnv, directMeta);

  const probeFn = options.probeDatabaseIdentity ?? defaultProbeDatabaseIdentity;
  const liveProbe = await probeFn(rawEnv.DIRECT_URL.trim());

  if (!liveProbe?.dbName || liveProbe.dbName !== expectedDbName) {
    throw new Error(
      'Verificação SQL falhou: current_database() não corresponde a EXPECTED_DB_NAME.',
    );
  }

  if (
    targetEnv !== 'production' &&
    liveProbe.envMarker &&
    liveProbe.envMarker === 'production'
  ) {
    throw new Error(
      'BLOQUEIO CRÍTICO: A base de dados ligada está marcada internamente como "production".',
    );
  }

  return {
    verified: true,
    targetEnv,
    databaseNameMatched: true,
    endpointMatched: true,
    neonApiVerified: Boolean(neonApiCheck?.verified),
  };
}

function runPrismaMigrateDeploy(databaseUrl) {
  const prismaCli = path.resolve(projectRoot, 'node_modules/prisma/build/index.js');
  if (!fs.existsSync(prismaCli)) {
    throw new Error('CLI do Prisma não encontrado em node_modules/prisma.');
  }

  return execFileSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
    cwd: projectRoot,
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      DIRECT_URL: databaseUrl,
    },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

async function main() {
  const controlledCli = process.argv.includes('--controlled');
  const policy = evaluateMigrationExecutionPolicy(process.env, { controlledCli });

  if (!policy.allowed) {
    if (policy.abort) {
      console.error(`[FlowMenu DB Guard] ABORTADO: ${policy.reason}`);
      process.exit(1);
    }
    console.log(`[FlowMenu DB Guard] ${policy.reason}`);
    return;
  }

  const syncUrl = resolveSyncDatabaseUrl(process.env);
  if (!syncUrl) {
    console.error(
      '[FlowMenu DB Guard] ABORTADO: DATABASE_URL / DIRECT_URL ausente ou inválida.',
    );
    process.exit(1);
  }

  try {
    const verification = await verifyDatabaseTargetIdentity(process.env);
    console.log(
      `[FlowMenu DB Guard] Identidade confirmada (ambiente=${verification.targetEnv}, db_match=${verification.databaseNameMatched}, endpoint_match=${verification.endpointMatched}, neon_api=${verification.neonApiVerified}).`,
    );
    console.log('[FlowMenu DB Guard] A aplicar migrações formais com prisma migrate deploy...');
    const out = runPrismaMigrateDeploy(syncUrl);
    if (out) console.log(sanitizeDatabaseDiagnostics(out));
    console.log('[FlowMenu DB Guard] Migrações aplicadas com sucesso.');
  } catch (err) {
    const rawFailure = err instanceof Error ? err.message : String(err);
    console.error('[FlowMenu DB Guard] ABORTADO:', sanitizeDatabaseDiagnostics(rawFailure));
    process.exit(1);
  }
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isEntrypoint) {
  void main();
}
