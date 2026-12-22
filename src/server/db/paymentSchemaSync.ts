import type { PrismaClient } from '../../generated/prisma/client.ts';

declare global {
  var _flowmenuPaymentColsPromise: Promise<void> | undefined;
}

async function arePaymentColumnsAlreadyPresent(prisma: PrismaClient): Promise<boolean> {
  try {
    const rows = await prisma.$queryRaw<Array<{ column_name: string }>>`
      SELECT column_name::text AS column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'restaurant_settings'
        AND column_name IN (
          'payment_bank_name',
          'payment_iban',
          'payment_account_holder',
          'payment_express_phone'
        )
    `;
    return rows.length >= 4;
  } catch {
    return false;
  }
}

export async function ensureRestaurantPaymentColumnsOnce(prisma: PrismaClient): Promise<void> {
  if (
    process.env.NODE_ENV === 'production' ||
    process.env.NODE_ENV === 'test' ||
    process.env.VERCEL === '1'
  ) {
    return;
  }
  if (!globalThis._flowmenuPaymentColsPromise) {
    globalThis._flowmenuPaymentColsPromise = (async () => {
      try {
        if (await arePaymentColumnsAlreadyPresent(prisma)) {
          return;
        }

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
