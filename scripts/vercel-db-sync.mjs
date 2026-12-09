import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

export function shouldSyncDatabase(rawEnv = process.env) {
  const vercelEnv = (rawEnv.VERCEL_ENV || '').trim().toLowerCase();
  const gitRef = (rawEnv.VERCEL_GIT_COMMIT_REF || '').trim();

  // Preview builds must never run migrations against the shared production DB.
  // Only the dedicated QA branch is allowed to sync, using its isolated Neon variables.
  return vercelEnv !== 'preview' || gitRef === 'qa/client-simulation';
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

function runPrismaCommand(args, databaseUrl) {
  const prismaCli = path.resolve(projectRoot, 'node_modules/prisma/build/index.js');
  if (!fs.existsSync(prismaCli)) {
    throw new Error('CLI do Prisma não encontrado em node_modules/prisma.');
  }

  return execFileSync(process.execPath, [prismaCli, ...args], {
    cwd: projectRoot,
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
    },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function main() {
  if (!shouldSyncDatabase(process.env)) {
    console.log(
      `[FlowMenu Vercel] Preview da branch "${process.env.VERCEL_GIT_COMMIT_REF || 'desconhecida'}": a saltar sincronização da base de dados.`,
    );
    return;
  }

  const syncUrl = resolveSyncDatabaseUrl(process.env);
  if (!syncUrl) {
    console.log(
      '[FlowMenu Vercel] DATABASE_URL não configurada; a saltar sincronização automática do schema.',
    );
    return;
  }

  try {
    console.log('[FlowMenu Vercel] A aplicar migrações Prisma no PostgreSQL (Neon)...');
    const out = runPrismaCommand(['migrate', 'deploy'], syncUrl);
    if (out) console.log(out.trim());
    console.log('[FlowMenu Vercel] Base de dados sincronizada com sucesso via migrate deploy.');
  } catch (migrateError) {
    const stderr =
      migrateError && typeof migrateError === 'object' && 'stderr' in migrateError
        ? String(migrateError.stderr || '')
        : '';
    const stdout =
      migrateError && typeof migrateError === 'object' && 'stdout' in migrateError
        ? String(migrateError.stdout || '')
        : '';
    const combined = `${stdout}\n${stderr}`;

    // P3005 ocorre quando as tabelas já foram criadas anteriormente com prisma db push sem tabela _prisma_migrations
    const isProductionDeploy =
      (process.env.VERCEL_ENV || '').trim().toLowerCase() === 'production';
    const allowPushFallback =
      !isProductionDeploy || process.env.ALLOW_DB_PUSH_FALLBACK === 'true';

    if (
      allowPushFallback &&
      (combined.includes('P3005') || combined.includes('database schema is not empty'))
    ) {
      console.log(
        '[FlowMenu Vercel] Schema existente detectado (P3005); a sincronizar alterações com prisma db push --skip-generate...',
      );
      const pushOut = runPrismaCommand(['db', 'push', '--skip-generate'], syncUrl);
      if (pushOut) console.log(pushOut.trim());
      console.log('[FlowMenu Vercel] Schema Prisma sincronizado com sucesso.');
      return;
    }

    const rawFailure = combined || (migrateError instanceof Error ? migrateError.message : String(migrateError));
    const safeFailure = rawFailure
      .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, 'postgresql://[REDACTED]')
      .replace(/(?:password|secret|token)\s*[:=]\s*[^\s,;]+/gi, '[REDACTED]')
      .slice(0, 400);
    console.error('[FlowMenu Vercel] Falha ao sincronizar schema Prisma:', safeFailure);
    process.exit(1);
  }
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isEntrypoint) {
  main();
}
