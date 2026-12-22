import type { PrismaClient } from '../../generated/prisma/client.ts';

declare global {
  var _flowmenuCustomerSchemaPromise: Promise<void> | undefined;
}

async function isCustomerSchemaAlreadySynced(prisma: PrismaClient): Promise<boolean> {
  try {
    const [columnRows, tableRows] = await Promise.all([
      prisma.$queryRaw<Array<{ table_name: string; column_name: string }>>`
        SELECT table_name::text AS table_name, column_name::text AS column_name
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND (
            (table_name = 'users' AND column_name IN ('default_fulfillment', 'default_payment_method', 'default_order_notes'))
            OR (table_name = 'orders' AND column_name = 'loyalty_reward_redeemed')
            OR (table_name = 'order_items' AND column_name = 'selected_option_ids')
          )
      `,
      prisma.$queryRaw<Array<{ table_name: string }>>`
        SELECT table_name::text AS table_name
        FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_name IN ('favorite_products', 'customer_addresses')
      `,
    ]);

    return columnRows.length >= 5 && tableRows.length >= 2;
  } catch {
    return false;
  }
}

export async function ensureCustomerExperienceSchemaOnce(prisma: PrismaClient): Promise<void> {
  if (
    process.env.NODE_ENV === 'production' ||
    process.env.NODE_ENV === 'test' ||
    process.env.VERCEL === '1'
  ) {
    return;
  }
  if (!globalThis._flowmenuCustomerSchemaPromise) {
    globalThis._flowmenuCustomerSchemaPromise = (async () => {
      try {
        if (await isCustomerSchemaAlreadySynced(prisma)) {
          return;
        }

        await prisma.$executeRawUnsafe(`
          ALTER TABLE "public"."users"
          ADD COLUMN IF NOT EXISTS "default_fulfillment" TEXT DEFAULT 'ENTREGA',
          ADD COLUMN IF NOT EXISTS "default_payment_method" TEXT,
          ADD COLUMN IF NOT EXISTS "default_order_notes" TEXT;
        `);

        await prisma.$executeRawUnsafe(`
          ALTER TABLE "public"."orders"
          ADD COLUMN IF NOT EXISTS "loyalty_reward_redeemed" BOOLEAN NOT NULL DEFAULT false;
        `);

        await prisma.$executeRawUnsafe(`
          ALTER TABLE "public"."order_items"
          ADD COLUMN IF NOT EXISTS "selected_option_ids" JSONB;
        `);

        await prisma.$executeRawUnsafe(`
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
        `);

        await prisma.$executeRawUnsafe(`
          CREATE UNIQUE INDEX IF NOT EXISTS "favorite_products_user_id_product_id_key"
          ON "public"."favorite_products"("user_id", "product_id");
        `);

        await prisma.$executeRawUnsafe(`
          CREATE INDEX IF NOT EXISTS "favorite_products_user_id_restaurant_id_idx"
          ON "public"."favorite_products"("user_id", "restaurant_id");
        `);

        await prisma.$executeRawUnsafe(`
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
        `);

        await prisma.$executeRawUnsafe(`
          CREATE INDEX IF NOT EXISTS "customer_addresses_user_id_is_default_idx"
          ON "public"."customer_addresses"("user_id", "is_default");
        `);
      } catch (err) {
        globalThis._flowmenuCustomerSchemaPromise = undefined;
        throw err;
      }
    })();
  }

  await globalThis._flowmenuCustomerSchemaPromise;
}
