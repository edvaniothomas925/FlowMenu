-- AlterTable
ALTER TABLE "public"."users" ADD COLUMN "phone" TEXT;

-- AlterTable
ALTER TABLE "public"."orders" ADD COLUMN "customer_user_id" UUID;

-- CreateTable
CREATE TABLE "public"."order_notifications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "restaurant_id" UUID NOT NULL,
    "status" "public"."OrderStatus" NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "orders_customer_user_id_created_at_idx" ON "public"."orders"("customer_user_id", "created_at");

-- CreateIndex
CREATE INDEX "order_notifications_user_id_is_read_created_at_idx" ON "public"."order_notifications"("user_id", "is_read", "created_at");

-- CreateIndex
CREATE INDEX "order_notifications_order_id_idx" ON "public"."order_notifications"("order_id");

-- AddForeignKey
ALTER TABLE "public"."orders" ADD CONSTRAINT "orders_customer_user_id_fkey" FOREIGN KEY ("customer_user_id") REFERENCES "public"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."order_notifications" ADD CONSTRAINT "order_notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."order_notifications" ADD CONSTRAINT "order_notifications_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."order_notifications" ADD CONSTRAINT "order_notifications_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
