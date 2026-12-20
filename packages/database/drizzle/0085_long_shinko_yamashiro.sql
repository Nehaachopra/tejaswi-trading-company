CREATE TYPE "public"."ledger_edit_note" AS ENUM('edited', 'date_changed');--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD COLUMN "edit_note" "ledger_edit_note";