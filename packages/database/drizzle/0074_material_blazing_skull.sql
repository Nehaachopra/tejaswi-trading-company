ALTER TABLE "sale_order_products" ALTER COLUMN "product_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "sale_order_products" ADD COLUMN "sub_category_id" uuid;--> statement-breakpoint
ALTER TABLE "sale_order_products" ADD COLUMN "sub_category_name" varchar(50);--> statement-breakpoint
ALTER TABLE "sale_order_products" ADD COLUMN "pack_size_code" "unit_quantity_code_enum";--> statement-breakpoint
ALTER TABLE "sale_order_products" ADD COLUMN "pack_size" integer;--> statement-breakpoint
ALTER TABLE "sale_order_products" ADD COLUMN "pack_count" integer;--> statement-breakpoint
ALTER TABLE "sale_order_products" ADD CONSTRAINT "sale_order_products_product_or_open" CHECK ("sale_order_products"."product_id" IS NOT NULL OR (
        "sale_order_products"."sub_category_id" IS NOT NULL AND "sale_order_products"."sub_category_name" IS NOT NULL AND "sale_order_products"."pack_size_code" IS NOT NULL
        AND "sale_order_products"."pack_size" IS NOT NULL AND "sale_order_products"."pack_count" IS NOT NULL
      ));