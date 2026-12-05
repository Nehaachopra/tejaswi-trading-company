ALTER TABLE "ledgers" DROP CONSTRAINT "ledgers_made_by_transaction_id_transactions_id_fk";
--> statement-breakpoint
DROP INDEX "ledgers_made_by_transaction_id_idx";--> statement-breakpoint
ALTER TABLE "ledgers" DROP COLUMN "made_by_transaction_id";