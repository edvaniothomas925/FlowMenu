import type { PrismaClient } from '@prisma/client';

declare global {
  var _flowmenuPaymentColsPromise: Promise<void> | undefined;
}

export async function ensureRestaurantPaymentColumnsOnce(prisma: PrismaClient): Promise<void> {
  if (!globalThis._flowmenuPaymentColsPromise) {
    globalThis._flowmenuPaymentColsPromise = (async () => {
      try {
        await prisma.$executeRawUnsafe(`
          ALTER TABLE "public"."restaurant_settings"
          ADD COLUMN IF NOT EXISTS "payment_bank_name" TEXT,
          ADD COLUMN IF NOT EXISTS "payment_iban" TEXT,
          ADD COLUMN IF NOT EXISTS "payment_account_holder" TEXT,
          ADD COLUMN IF NOT EXISTS "payment_express_phone" TEXT;
        `);
      } catch (err) {
        globalThis._flowmenuPaymentColsPromise = undefined;
        throw err;
      }
    })();
  }
  await globalThis._flowmenuPaymentColsPromise;
}
