ALTER TABLE "order_edits" DROP CONSTRAINT "order_edits_product_for_items";--> statement-breakpoint
ALTER TABLE "order_edits" ADD COLUMN "item_name" varchar(100);--> statement-breakpoint
ALTER TABLE "order_edits" ADD CONSTRAINT "order_edits_product_for_items" CHECK (CASE WHEN "order_edits"."field" IN ('item_added', 'item_removed', 'quantity', 'rate')
        THEN ("order_edits"."product_id" IS NULL) <> ("order_edits"."item_name" IS NULL)
        ELSE "order_edits"."product_id" IS NULL AND "order_edits"."item_name" IS NULL END);