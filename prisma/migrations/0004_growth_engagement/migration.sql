-- CreateEnum (idempotent)
DO $$ BEGIN
  CREATE TYPE "public"."BillingCycle" AS ENUM ('MONTHLY', 'QUARTERLY', 'SEMIANNUAL');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "public"."TableCallType" AS ENUM ('CHAMAR_EMPREGADO', 'PEDIR_CONTA');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "public"."TableCallStatus" AS ENUM ('OPEN', 'RESOLVED');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "public"."RenewalRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- AlterTable: restaurants
ALTER TABLE "public"."restaurants"
ADD COLUMN IF NOT EXISTS "is_sponsored_feature" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "sponsored_until" TIMESTAMP(3);

-- AlterTable: products
ALTER TABLE "public"."products"
ADD COLUMN IF NOT EXISTS "promo_price_kz" DECIMAL(12,2),
ADD COLUMN IF NOT EXISTS "promo_label" TEXT,
ADD COLUMN IF NOT EXISTS "options_json" JSONB;

-- AlterTable: orders
ALTER TABLE "public"."orders"
ADD COLUMN IF NOT EXISTS "table_label" TEXT,
ADD COLUMN IF NOT EXISTS "loyalty_awarded" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable: order_items
ALTER TABLE "public"."order_items"
ADD COLUMN IF NOT EXISTS "selected_options_summary" TEXT;

-- AlterTable: subscriptions
ALTER TABLE "public"."subscriptions"
ADD COLUMN IF NOT EXISTS "billing_cycle" "public"."BillingCycle" NOT NULL DEFAULT 'MONTHLY';

-- AlterTable: restaurant_settings
ALTER TABLE "public"."restaurant_settings"
ADD COLUMN IF NOT EXISTS "loyalty_enabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "loyalty_target_orders" INTEGER NOT NULL DEFAULT 8,
ADD COLUMN IF NOT EXISTS "loyalty_reward_text" TEXT;

-- CreateTable: table_calls
CREATE TABLE IF NOT EXISTS "public"."table_calls" (
    "id" UUID NOT NULL,
    "restaurant_id" UUID NOT NULL,
    "table_label" TEXT NOT NULL,
    "call_type" "public"."TableCallType" NOT NULL,
    "status" "public"."TableCallStatus" NOT NULL DEFAULT 'OPEN',
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMP(3),

    CONSTRAINT "table_calls_pkey" PRIMARY KEY ("id")
);

-- CreateTable: loyalty_cards
CREATE TABLE IF NOT EXISTS "public"."loyalty_cards" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "restaurant_id" UUID NOT NULL,
    "stamps_count" INTEGER NOT NULL DEFAULT 0,
    "redeemed_count" INTEGER NOT NULL DEFAULT 0,
    "last_stamp_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "loyalty_cards_pkey" PRIMARY KEY ("id")
);

-- CreateTable: reviews
CREATE TABLE IF NOT EXISTS "public"."reviews" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "restaurant_id" UUID NOT NULL,
    "rating" INTEGER NOT NULL,
    "tag" TEXT,
    "comment" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable: favorite_restaurants
CREATE TABLE IF NOT EXISTS "public"."favorite_restaurants" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "restaurant_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "favorite_restaurants_pkey" PRIMARY KEY ("id")
);

-- CreateTable: renewal_requests
CREATE TABLE IF NOT EXISTS "public"."renewal_requests" (
    "id" UUID NOT NULL,
    "restaurant_id" UUID NOT NULL,
    "subscription_id" UUID,
    "plan" "public"."PlanTier" NOT NULL,
    "billing_cycle" "public"."BillingCycle" NOT NULL DEFAULT 'MONTHLY',
    "amount_kz" DECIMAL(12,2) NOT NULL,
    "method" TEXT NOT NULL DEFAULT 'MULTICAIXA_EXPRESS',
    "reference" TEXT NOT NULL,
    "proof_url" TEXT,
    "notes" TEXT,
    "status" "public"."RenewalRequestStatus" NOT NULL DEFAULT 'PENDING',
    "reviewed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "renewal_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "restaurants_is_sponsored_feature_idx" ON "public"."restaurants"("is_sponsored_feature");
CREATE INDEX IF NOT EXISTS "table_calls_restaurant_id_status_created_at_idx" ON "public"."table_calls"("restaurant_id", "status", "created_at");
CREATE UNIQUE INDEX IF NOT EXISTS "loyalty_cards_user_id_restaurant_id_key" ON "public"."loyalty_cards"("user_id", "restaurant_id");
CREATE INDEX IF NOT EXISTS "loyalty_cards_restaurant_id_stamps_count_idx" ON "public"."loyalty_cards"("restaurant_id", "stamps_count");
CREATE UNIQUE INDEX IF NOT EXISTS "reviews_order_id_key" ON "public"."reviews"("order_id");
CREATE INDEX IF NOT EXISTS "reviews_restaurant_id_created_at_idx" ON "public"."reviews"("restaurant_id", "created_at");
CREATE INDEX IF NOT EXISTS "reviews_user_id_idx" ON "public"."reviews"("user_id");
CREATE UNIQUE INDEX IF NOT EXISTS "favorite_restaurants_user_id_restaurant_id_key" ON "public"."favorite_restaurants"("user_id", "restaurant_id");
CREATE INDEX IF NOT EXISTS "favorite_restaurants_user_id_idx" ON "public"."favorite_restaurants"("user_id");
CREATE INDEX IF NOT EXISTS "renewal_requests_status_created_at_idx" ON "public"."renewal_requests"("status", "created_at");
CREATE INDEX IF NOT EXISTS "renewal_requests_restaurant_id_created_at_idx" ON "public"."renewal_requests"("restaurant_id", "created_at");

-- AddForeignKey (idempotent)
DO $$ BEGIN
  ALTER TABLE "public"."table_calls" ADD CONSTRAINT "table_calls_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "public"."loyalty_cards" ADD CONSTRAINT "loyalty_cards_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "public"."loyalty_cards" ADD CONSTRAINT "loyalty_cards_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "public"."reviews" ADD CONSTRAINT "reviews_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "public"."reviews" ADD CONSTRAINT "reviews_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "public"."reviews" ADD CONSTRAINT "reviews_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "public"."favorite_restaurants" ADD CONSTRAINT "favorite_restaurants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "public"."favorite_restaurants" ADD CONSTRAINT "favorite_restaurants_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "public"."renewal_requests" ADD CONSTRAINT "renewal_requests_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "public"."renewal_requests" ADD CONSTRAINT "renewal_requests_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "public"."subscriptions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
