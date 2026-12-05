ALTER TABLE "sessions" ADD COLUMN "count_user_id" uuid;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "count_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "stock_count_products" ADD COLUMN "counted_by_id" uuid;--> statement-breakpoint
ALTER TABLE "stock_count_products" ADD COLUMN "added" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_count_user_id_users_id_fk" FOREIGN KEY ("count_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_count_products" ADD CONSTRAINT "stock_count_products_counted_by_id_users_id_fk" FOREIGN KEY ("counted_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;