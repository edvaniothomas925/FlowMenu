ALTER TABLE "public"."restaurant_settings"
ADD COLUMN IF NOT EXISTS "payment_bank_name" TEXT,
ADD COLUMN IF NOT EXISTS "payment_iban" TEXT,
ADD COLUMN IF NOT EXISTS "payment_account_holder" TEXT,
ADD COLUMN IF NOT EXISTS "payment_express_phone" TEXT;
