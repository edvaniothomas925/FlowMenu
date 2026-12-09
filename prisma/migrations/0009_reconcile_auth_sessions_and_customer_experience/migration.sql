-- Reconciliar colunas e tabelas introduzidas anteriormente via sync de runtime
-- para execução determinística por `prisma migrate deploy` (Neon PostgreSQL).

ALTER TABLE "public"."users"
ALTER COLUMN "password_hash" DROP NOT NULL;

ALTER TABLE "public"."users"
ADD COLUMN IF NOT EXISTS "google_id" TEXT,
ADD COLUMN IF NOT EXISTS "auth_provider" TEXT NOT NULL DEFAULT 'LOCAL',
ADD COLUMN IF NOT EXISTS "pin_hash" TEXT,
ADD COLUMN IF NOT EXISTS "onboarding_completed" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN IF NOT EXISTS "default_fulfillment" TEXT DEFAULT 'ENTREGA',
ADD COLUMN IF NOT EXISTS "default_payment_method" TEXT,
ADD COLUMN IF NOT EXISTS "default_order_notes" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "users_google_id_key"
ON "public"."users"("google_id");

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

CREATE UNIQUE INDEX IF NOT EXISTS "user_sessions_token_hash_key"
ON "public"."user_sessions"("token_hash");

CREATE INDEX IF NOT EXISTS "user_sessions_user_id_expires_at_idx"
ON "public"."user_sessions"("user_id", "expires_at");

ALTER TABLE "public"."orders"
ADD COLUMN IF NOT EXISTS "loyalty_reward_redeemed" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "public"."order_items"
ADD COLUMN IF NOT EXISTS "selected_option_ids" JSONB;

CREATE TABLE IF NOT EXISTS "public"."favorite_products" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "restaurant_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "favorite_products_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "favorite_products_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "public"."users"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "favorite_products_restaurant_id_fkey"
    FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "favorite_products_product_id_fkey"
    FOREIGN KEY ("product_id") REFERENCES "public"."products"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "favorite_products_user_id_product_id_key"
ON "public"."favorite_products"("user_id", "product_id");

CREATE INDEX IF NOT EXISTS "favorite_products_user_id_restaurant_id_idx"
ON "public"."favorite_products"("user_id", "restaurant_id");

CREATE TABLE IF NOT EXISTS "public"."customer_addresses" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "label" TEXT NOT NULL,
  "address_line" TEXT NOT NULL,
  "reference_point" TEXT,
  "latitude" DOUBLE PRECISION,
  "longitude" DOUBLE PRECISION,
  "is_default" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "customer_addresses_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "customer_addresses_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "public"."users"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "customer_addresses_user_id_is_default_idx"
ON "public"."customer_addresses"("user_id", "is_default");
