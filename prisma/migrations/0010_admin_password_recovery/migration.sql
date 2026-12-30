-- CreateEnum
DO $$
BEGIN
  CREATE TYPE "PasswordRecoveryStatus" AS ENUM (
    'PENDING',
    'APPROVED',
    'REJECTED',
    'USED',
    'INVALIDATED',
    'EXPIRED'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- AlterTable password_reset_tokens
ALTER TABLE "password_reset_tokens"
  ALTER COLUMN "token_hash" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "purpose" TEXT NOT NULL DEFAULT 'PASSWORD_RECOVERY',
  ADD COLUMN IF NOT EXISTS "status" "PasswordRecoveryStatus" NOT NULL DEFAULT 'PENDING',
  ADD COLUMN IF NOT EXISTS "attempts_count" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "max_attempts" INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS "request_ip_hash" TEXT,
  ADD COLUMN IF NOT EXISTS "reviewed_by_user_id" UUID,
  ADD COLUMN IF NOT EXISTS "reviewed_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "rejection_reason" TEXT,
  ADD COLUMN IF NOT EXISTS "issued_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Mark pre-existing legacy rows safely without deleting data
UPDATE "password_reset_tokens"
SET "status" = 'USED'
WHERE "used_at" IS NOT NULL AND "status" = 'PENDING';

UPDATE "password_reset_tokens"
SET "status" = 'EXPIRED'
WHERE "used_at" IS NULL AND "expires_at" <= CURRENT_TIMESTAMP AND "status" = 'PENDING';

-- CreateIndex
CREATE INDEX IF NOT EXISTS "password_reset_tokens_user_id_status_created_at_idx"
  ON "password_reset_tokens"("user_id", "status", "created_at");

CREATE INDEX IF NOT EXISTS "password_reset_tokens_status_created_at_idx"
  ON "password_reset_tokens"("status", "created_at");
