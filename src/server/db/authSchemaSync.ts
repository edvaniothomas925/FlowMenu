import type { PrismaClient } from '@prisma/client';

declare global {
  var _flowmenuAuthSchemaPromise: Promise<void> | undefined;
}

export async function ensureAuthSchemaOnce(prisma: PrismaClient): Promise<void> {
  if (!globalThis._flowmenuAuthSchemaPromise) {
    globalThis._flowmenuAuthSchemaPromise = (async () => {
      try {
        await prisma.$executeRawUnsafe(`
          ALTER TABLE "public"."users"
          ALTER COLUMN "password_hash" DROP NOT NULL;
        `);

        await prisma.$executeRawUnsafe(`
          ALTER TABLE "public"."users"
          ADD COLUMN IF NOT EXISTS "google_id" TEXT,
          ADD COLUMN IF NOT EXISTS "auth_provider" TEXT NOT NULL DEFAULT 'LOCAL',
          ADD COLUMN IF NOT EXISTS "pin_hash" TEXT,
          ADD COLUMN IF NOT EXISTS "onboarding_completed" BOOLEAN NOT NULL DEFAULT true;
        `);

        await prisma.$executeRawUnsafe(`
          CREATE UNIQUE INDEX IF NOT EXISTS "users_google_id_key"
          ON "public"."users"("google_id");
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
      } catch (err) {
        globalThis._flowmenuAuthSchemaPromise = undefined;
        throw err;
      }
    })();
  }

  await globalThis._flowmenuAuthSchemaPromise;
}
