CREATE TABLE "stock_count_resolutions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"stock_count_product_id" uuid NOT NULL,
	"how" "discrepancy_reason" NOT NULL,
	"quantity" integer NOT NULL,
	"transaction_id" uuid NOT NULL,
	"remarks" varchar(100),
	"created_by_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_count_resolution_quantity_positive" CHECK ("stock_count_resolutions"."quantity" > 0)
);
--> statement-breakpoint
ALTER TABLE "stock_count_resolutions" ADD CONSTRAINT "stock_count_resolutions_stock_count_product_id_stock_count_products_id_fk" FOREIGN KEY ("stock_count_product_id") REFERENCES "public"."stock_count_products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_count_resolutions" ADD CONSTRAINT "stock_count_resolutions_transaction_id_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."transactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_count_resolutions" ADD CONSTRAINT "stock_count_resolutions_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stock_count_resolutions_line_idx" ON "stock_count_resolutions" USING btree ("stock_count_product_id");