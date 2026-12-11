ALTER TABLE "purchase_orders" ADD COLUMN "cancelled_by_id" uuid;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN "cancelled_by_name" varchar(255);--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "cancelled_by_id" uuid;--> statement-breakpoint
ALTER TABLE "sale_orders" ADD COLUMN "cancelled_by_name" varchar(255);--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_cancelled_by_id_users_id_fk" FOREIGN KEY ("cancelled_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_orders" ADD CONSTRAINT "sale_orders_cancelled_by_id_users_id_fk" FOREIGN KEY ("cancelled_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;