ALTER TABLE "godowns" ADD COLUMN "address_line_1" varchar(200);--> statement-breakpoint
ALTER TABLE "godowns" ADD COLUMN "address_line_2" varchar(200);--> statement-breakpoint
ALTER TABLE "godowns" ADD COLUMN "landmark" varchar(150);--> statement-breakpoint
ALTER TABLE "godowns" ADD COLUMN "city" varchar(100);--> statement-breakpoint
ALTER TABLE "godowns" ADD COLUMN "district" varchar(100);--> statement-breakpoint
ALTER TABLE "godowns" ADD COLUMN "state" varchar(100);--> statement-breakpoint
ALTER TABLE "godowns" ADD COLUMN "state_code" "gst_place_of_supply";--> statement-breakpoint
ALTER TABLE "godowns" ADD COLUMN "postal_code" varchar(6);--> statement-breakpoint
ALTER TABLE "godowns" DROP COLUMN "address";