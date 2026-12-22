import type { PrismaClient } from '../../generated/prisma/client.ts';

declare global {
  var _flowmenuAuthSchemaPromise: Promise<void> | undefined;
}

const REQUIRED_USER_COLUMNS = [
  'google_id',
  'auth_provider',
  'pin_hash',
  'onboarding_completed',
  'sessions_revoked_at',
  'email_verified_at',
] as const;

const REQUIRED_TABLES = [
  'user_sessions',
  'rate_limit_buckets',
  'audit_logs',
  'commercial_diagnostic_leads',
  'password_reset_tokens',
] as const;

async function isAuthSchemaAlreadySynced(prisma: PrismaClient): Promise<boolean> {
  try {
    const [columnRows, extraColumnRows, tableRows] = await Promise.all([
      prisma.$queryRaw<Array<{ column_name: string; is_nullable: string }>>`
        SELECT column_name::text AS column_name, is_nullable::text AS is_nullable
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'users'
          AND column_name IN (
            'password_hash',
            'google_id',
            'auth_provider',
            'pin_hash',
            'onboarding_completed',
            'sessions_revoked_at',
            'email_verified_at'
          )
      `,
      prisma.$queryRaw<Array<{ table_name: string; column_name: string }>>`
        SELECT table_name::text AS table_name, column_name::text AS column_name
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND (
            (table_name = 'payments' AND column_name = 'recorded_by_user_id')
            OR (table_name = 'renewal_requests' AND column_name = 'reviewed_by_user_id')
          )
      `,
      prisma.$queryRaw<Array<{ table_name: string }>>`
        SELECT table_name::text AS table_name
        FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_name IN (
            'user_sessions',
            'rate_limit_buckets',
            'audit_logs',
            'commercial_diagnostic_leads',
            'password_reset_tokens'
          )
      `,
    ]);

    const existingTables = new Set(tableRows.map((row) => row.table_name));
    if (!REQUIRED_TABLES.every((table) => existingTables.has(table))) {
      return false;
    }

    if (extraColumnRows.length < 2) {
      return false;
    }

    const colMap = new Map(columnRows.map((row) => [row.column_name, row.is_nullable]));
    if (colMap.get('password_hash') !== 'YES') return false;
    return REQUIRED_USER_COLUMNS.every((col) => colMap.has(col));
  } catch {
    return false;
  }
}

export async function ensureAuthSchemaOnce(prisma: PrismaClient): Promise<void> {
  if (
    process.env.NODE_ENV === 'production' ||
    process.env.NODE_ENV === 'test' ||
    process.env.VERCEL === '1'
  ) {
    return;
  }
  if (!globalThis._flowmenuAuthSchemaPromise) {
    globalThis._flowmenuAuthSchemaPromise = (async () => {
      try {
        if (await isAuthSchemaAlreadySynced(prisma)) {
          return;
        }

        await prisma.$executeRawUnsafe(`
          ALTER TABLE "public"."users"
          ALTER COLUMN "password_hash" DROP NOT NULL;
        `);

        await prisma.$executeRawUnsafe(`
          ALTER TABLE "public"."users"
          ADD COLUMN IF NOT EXISTS "google_id" TEXT,
          ADD COLUMN IF NOT EXISTS "auth_provider" TEXT NOT NULL DEFAULT 'LOCAL',
          ADD COLUMN IF NOT EXISTS "pin_hash" TEXT,
          ADD COLUMN IF NOT EXISTS "onboarding_completed" BOOLEAN NOT NULL DEFAULT true,
          ADD COLUMN IF NOT EXISTS "sessions_revoked_at" TIMESTAMP(3),
          ADD COLUMN IF NOT EXISTS "email_verified_at" TIMESTAMP(3);
        `);

        await prisma.$executeRawUnsafe(`
          CREATE UNIQUE INDEX IF NOT EXISTS "users_google_id_key"
          ON "public"."users"("google_id");
        `);

        await prisma.$executeRawUnsafe(`
          ALTER TABLE "public"."payments"
          ADD COLUMN IF NOT EXISTS "recorded_by_user_id" UUID;
        `);

        await prisma.$executeRawUnsafe(`
          ALTER TABLE "public"."renewal_requests"
          ADD COLUMN IF NOT EXISTS "reviewed_by_user_id" UUID;
        `);

        await prisma.$executeRawUnsafe(`
          CREATE TABLE IF NOT EXISTS "public"."user_sessions" (
            "id" UUID NOT NULL,
            "user_id" UUID NOT NULL,
            "token_hash" TEXT NOT NULL,
            "expires_at" TIMESTAMP(3) NOT NULL,
            "revoked_at" TIMESTAMP(3),
            "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT "user_sessions_pkey" PRIMARY KEY ("id"),
            CONSTRAINT "user_sessions_user_id_fkey"
              FOREIGN KEY ("user_id") REFERENCES "public"."users"("id")
              ON DELETE CASCADE ON UPDATE CASCADE
          );
        `);

        await prisma.$executeRawUnsafe(`
          CREATE UNIQUE INDEX IF NOT EXISTS "user_sessions_token_hash_key"
          ON "public"."user_sessions"("token_hash");
        `);

        await prisma.$executeRawUnsafe(`
          CREATE INDEX IF NOT EXISTS "user_sessions_user_id_expires_at_idx"
          ON "public"."user_sessions"("user_id", "expires_at");
        `);

        await prisma.$executeRawUnsafe(`
          CREATE TABLE IF NOT EXISTS "public"."rate_limit_buckets" (
            "key" TEXT NOT NULL,
            "count" INTEGER NOT NULL DEFAULT 1,
            "reset_at" TIMESTAMP(3) NOT NULL,
            "blocked_until" TIMESTAMP(3),
            "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT "rate_limit_buckets_pkey" PRIMARY KEY ("key")
          );
        `);

        await prisma.$executeRawUnsafe(`
          CREATE INDEX IF NOT EXISTS "rate_limit_buckets_reset_at_idx"
          ON "public"."rate_limit_buckets"("reset_at");
        `);

        await prisma.$executeRawUnsafe(`
          CREATE TABLE IF NOT EXISTS "public"."audit_logs" (
            "id" UUID NOT NULL,
            "actor_user_id" UUID,
            "actor_email" TEXT,
            "action" TEXT NOT NULL,
            "entity_type" TEXT NOT NULL,
            "entity_id" TEXT,
            "restaurant_id" UUID,
            "metadata" JSONB,
            "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id"),
            CONSTRAINT "audit_logs_actor_user_id_fkey"
              FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id")
              ON DELETE SET NULL ON UPDATE CASCADE
          );
        `);

        await prisma.$executeRawUnsafe(`
          CREATE INDEX IF NOT EXISTS "audit_logs_created_at_idx"
          ON "public"."audit_logs"("created_at");
        `);

        await prisma.$executeRawUnsafe(`
          CREATE INDEX IF NOT EXISTS "audit_logs_actor_user_id_created_at_idx"
          ON "public"."audit_logs"("actor_user_id", "created_at");
        `);

        await prisma.$executeRawUnsafe(`
          CREATE INDEX IF NOT EXISTS "audit_logs_restaurant_id_created_at_idx"
          ON "public"."audit_logs"("restaurant_id", "created_at");
        `);

        await prisma.$executeRawUnsafe(`
          CREATE TABLE IF NOT EXISTS "public"."commercial_diagnostic_leads" (
            "id" UUID NOT NULL,
            "business_type" TEXT NOT NULL,
            "order_channel" TEXT NOT NULL,
            "daily_orders_bucket" TEXT NOT NULL,
            "has_digital_menu" TEXT NOT NULL,
            "pain_points_json" JSONB NOT NULL,
            "recommended_plan" "public"."PlanTier" NOT NULL,
            "contact_name" TEXT,
            "contact_phone" TEXT,
            "restaurant_name" TEXT,
            "city" TEXT,
            "source_page" TEXT,
            "status" TEXT NOT NULL DEFAULT 'NEW',
            "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT "commercial_diagnostic_leads_pkey" PRIMARY KEY ("id")
          );
        `);

        await prisma.$executeRawUnsafe(`
          CREATE INDEX IF NOT EXISTS "commercial_diagnostic_leads_created_at_idx"
          ON "public"."commercial_diagnostic_leads"("created_at");
        `);

        await prisma.$executeRawUnsafe(`
          CREATE INDEX IF NOT EXISTS "commercial_diagnostic_leads_recommended_plan_created_at_idx"
          ON "public"."commercial_diagnostic_leads"("recommended_plan", "created_at");
        `);

        await prisma.$executeRawUnsafe(`
          CREATE TABLE IF NOT EXISTS "public"."password_reset_tokens" (
            "id" UUID NOT NULL,
            "user_id" UUID NOT NULL,
            "token_hash" TEXT NOT NULL,
            "expires_at" TIMESTAMP(3) NOT NULL,
            "used_at" TIMESTAMP(3),
            "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT "password_reset_tokens_pkey" PRIMARY KEY ("id"),
            CONSTRAINT "password_reset_tokens_user_id_fkey"
              FOREIGN KEY ("user_id") REFERENCES "public"."users"("id")
              ON DELETE CASCADE ON UPDATE CASCADE
          );
        `);

        await prisma.$executeRawUnsafe(`
          CREATE UNIQUE INDEX IF NOT EXISTS "password_reset_tokens_token_hash_key"
          ON "public"."password_reset_tokens"("token_hash");
        `);

        await prisma.$executeRawUnsafe(`
          CREATE INDEX IF NOT EXISTS "password_reset_tokens_user_id_expires_at_idx"
          ON "public"."password_reset_tokens"("user_id", "expires_at");
        `);

        globalThis._flowmenuRateLimitTableStatus = { ready: true, checkedAt: Date.now() };
      } catch (err) {
        globalThis._flowmenuAuthSchemaPromise = undefined;
        throw err;
      }
    })();
  }

  await globalThis._flowmenuAuthSchemaPromise;
}
