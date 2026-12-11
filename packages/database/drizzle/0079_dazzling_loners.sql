ALTER TABLE "purchase_orders" ALTER COLUMN "party_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "purchase_order_products" ALTER COLUMN "product_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "purchase_order_products" ALTER COLUMN "rate_before_gst" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN "supplier_name" varchar(150);--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN "supplier_phone" varchar(10);--> statement-breakpoint
ALTER TABLE "purchase_order_products" ADD COLUMN "sub_category_id" uuid;--> statement-breakpoint
ALTER TABLE "purchase_order_products" ADD COLUMN "sub_category_name" varchar(50);--> statement-breakpoint
ALTER TABLE "purchase_order_products" ADD COLUMN "pack_size_code" "unit_quantity_code_enum";--> statement-breakpoint
ALTER TABLE "purchase_order_products" ADD COLUMN "pack_size" integer;--> statement-breakpoint
ALTER TABLE "purchase_order_products" ADD COLUMN "pack_count" integer;--> statement-breakpoint
ALTER TABLE "purchase_order_products" ADD COLUMN "received_quantity" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_supplier_or_name" CHECK (("purchase_orders"."party_id" IS NULL) <> ("purchase_orders"."supplier_name" IS NULL));--> statement-breakpoint
ALTER TABLE "purchase_order_products" ADD CONSTRAINT "purchase_order_products_product_or_open" CHECK ("purchase_order_products"."product_id" IS NOT NULL OR (
        "purchase_order_products"."sub_category_id" IS NOT NULL AND "purchase_order_products"."sub_category_name" IS NOT NULL AND "purchase_order_products"."pack_size_code" IS NOT NULL
        AND "purchase_order_products"."pack_size" IS NOT NULL AND "purchase_order_products"."pack_count" IS NOT NULL
      ));--> statement-breakpoint
ALTER TABLE "purchase_order_products" ADD CONSTRAINT "purchase_order_products_received_quantity_non_negative" CHECK ("purchase_order_products"."received_quantity" >= 0);