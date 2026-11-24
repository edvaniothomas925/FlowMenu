DO $$ BEGIN
  CREATE TYPE "public"."NotificationCategory" AS ENUM (
    'TABLE_CALL',
    'TABLE_CALL_RESOLVED',
    'NEW_ORDER',
    'ORDER_STATUS',
    'NEW_REVIEW',
    'LOYALTY_REWARD',
    'SUBSCRIPTION_ALERT',
    'RENEWAL_SUBMITTED',
    'TEAM_ACCESS'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "public"."NotificationAudience" AS ENUM (
    'CUSTOMER',
    'RESTAURANT',
    'SUPER_ADMIN'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "public"."table_calls"
  ADD COLUMN IF NOT EXISTS "customer_user_id" UUID;

DO $$ BEGIN
  ALTER TABLE "public"."table_calls"
    ADD CONSTRAINT "table_calls_customer_user_id_fkey"
    FOREIGN KEY ("customer_user_id") REFERENCES "public"."users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "public"."system_notifications" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "restaurant_id" UUID,
  "category" "public"."NotificationCategory" NOT NULL,
  "audience" "public"."NotificationAudience" NOT NULL DEFAULT 'CUSTOMER',
  "title" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "action_path" TEXT,
  "reference_id" TEXT,
  "is_read" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "system_notifications_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "system_notifications_user_id_is_read_created_at_idx"
  ON "public"."system_notifications"("user_id", "is_read", "created_at");

CREATE INDEX IF NOT EXISTS "system_notifications_restaurant_id_created_at_idx"
  ON "public"."system_notifications"("restaurant_id", "created_at");

DO $$ BEGIN
  ALTER TABLE "public"."system_notifications"
    ADD CONSTRAINT "system_notifications_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "public"."users"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "public"."system_notifications"
    ADD CONSTRAINT "system_notifications_restaurant_id_fkey"
    FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
