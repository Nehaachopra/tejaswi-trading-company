ALTER TYPE "public"."discrepancy_reason" ADD VALUE 'sale_not_recorded' BEFORE 'other';--> statement-breakpoint
ALTER TYPE "public"."discrepancy_reason" ADD VALUE 'purchase_not_recorded' BEFORE 'other';--> statement-breakpoint
ALTER TYPE "public"."transaction_type" ADD VALUE 'stock_adjustment' BEFORE 'opening_balance';--> statement-breakpoint
ALTER TABLE "stock_count_products" DROP CONSTRAINT "stock_count_shortage_needs_reason";--> statement-breakpoint
ALTER TABLE "stock_count_products" ADD CONSTRAINT "stock_count_resolved_mismatch_needs_reason" CHECK ("stock_count_products"."approved_at" IS NULL
        OR "stock_count_products"."counted_quantity" = "stock_count_products"."system_quantity"
        OR "stock_count_products"."discrepancy_reason" IS NOT NULL);
