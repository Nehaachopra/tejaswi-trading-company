ALTER TABLE "purchase_order_products" DROP CONSTRAINT "purchase_order_products_product_or_open";--> statement-breakpoint
ALTER TABLE "purchase_order_products" ADD COLUMN "category_id" uuid;--> statement-breakpoint
ALTER TABLE "purchase_order_products" ADD COLUMN "category_name" varchar(50);--> statement-breakpoint
ALTER TABLE "purchase_order_products" ADD CONSTRAINT "purchase_order_products_product_or_open" CHECK ("purchase_order_products"."product_id" IS NOT NULL OR (
        ("purchase_order_products"."sub_category_id" IS NOT NULL OR "purchase_order_products"."category_name" IS NOT NULL) AND "purchase_order_products"."sub_category_name" IS NOT NULL AND "purchase_order_products"."pack_size_code" IS NOT NULL
        AND "purchase_order_products"."pack_size" IS NOT NULL AND "purchase_order_products"."pack_count" IS NOT NULL
      ));