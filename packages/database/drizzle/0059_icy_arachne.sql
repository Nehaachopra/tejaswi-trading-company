CREATE TYPE "public"."godown_type" AS ENUM('godown', 'office');--> statement-breakpoint
ALTER TABLE "godowns" DROP CONSTRAINT "godowns_owned_has_no_rental_details";--> statement-breakpoint
ALTER TABLE "godowns" ADD COLUMN "type" "godown_type" DEFAULT 'godown' NOT NULL;--> statement-breakpoint
ALTER TABLE "godowns" ADD COLUMN "security_deposit" numeric(15, 2);--> statement-breakpoint
ALTER TABLE "godowns" ADD CONSTRAINT "godowns_security_deposit_positive" CHECK ("godowns"."security_deposit" IS NULL
      OR "godowns"."security_deposit" > 0);--> statement-breakpoint
ALTER TABLE "godowns" ADD CONSTRAINT "godowns_owned_has_no_rental_details" CHECK ("godowns"."ownership" <> 'owned'
      OR (
        "godowns"."rent" IS NULL
        AND "godowns"."rent_timing_in_months" IS NULL
        AND "godowns"."landlord_id" IS NULL
        AND "godowns"."security_deposit" IS NULL
      ));