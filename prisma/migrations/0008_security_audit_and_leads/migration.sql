ALTER TABLE "public"."users"
ADD COLUMN IF NOT EXISTS "sessions_revoked_at" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "email_verified_at" TIMESTAMP(3);

ALTER TABLE "public"."payments"
ADD COLUMN IF NOT EXISTS "recorded_by_user_id" UUID;

ALTER TABLE "public"."renewal_requests"
ADD COLUMN IF NOT EXISTS "reviewed_by_user_id" UUID;

CREATE TABLE IF NOT EXISTS "public"."rate_limit_buckets" (
  "key" TEXT NOT NULL,
  "count" INTEGER NOT NULL DEFAULT 1,
  "reset_at" TIMESTAMP(3) NOT NULL,
  "blocked_until" TIMESTAMP(3),
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "rate_limit_buckets_pkey" PRIMARY KEY ("key")
);

CREATE INDEX IF NOT EXISTS "rate_limit_buckets_reset_at_idx"
ON "public"."rate_limit_buckets"("reset_at");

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

CREATE INDEX IF NOT EXISTS "audit_logs_created_at_idx"
ON "public"."audit_logs"("created_at");

CREATE INDEX IF NOT EXISTS "audit_logs_actor_user_id_created_at_idx"
ON "public"."audit_logs"("actor_user_id", "created_at");

CREATE INDEX IF NOT EXISTS "audit_logs_restaurant_id_created_at_idx"
ON "public"."audit_logs"("restaurant_id", "created_at");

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

CREATE INDEX IF NOT EXISTS "commercial_diagnostic_leads_created_at_idx"
ON "public"."commercial_diagnostic_leads"("created_at");

CREATE INDEX IF NOT EXISTS "commercial_diagnostic_leads_recommended_plan_created_at_idx"
ON "public"."commercial_diagnostic_leads"("recommended_plan", "created_at");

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

CREATE UNIQUE INDEX IF NOT EXISTS "password_reset_tokens_token_hash_key"
ON "public"."password_reset_tokens"("token_hash");

CREATE INDEX IF NOT EXISTS "password_reset_tokens_user_id_expires_at_idx"
ON "public"."password_reset_tokens"("user_id", "expires_at");
