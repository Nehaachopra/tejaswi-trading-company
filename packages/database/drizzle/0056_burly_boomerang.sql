ALTER TABLE "payments" DROP CONSTRAINT "payments_interest_on_a_loan";--> statement-breakpoint
ALTER TABLE "payments" ALTER COLUMN "paid_for" SET DATA TYPE text;--> statement-breakpoint
DROP TYPE "public"."paid_for";--> statement-breakpoint
CREATE TYPE "public"."paid_for" AS ENUM('supplier', 'loan_repaid', 'interest_paid', 'loan_given', 'expense', 'tax_paid');--> statement-breakpoint
ALTER TABLE "payments" ALTER COLUMN "paid_for" SET DATA TYPE "public"."paid_for" USING "paid_for"::"public"."paid_for";--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_interest_on_a_loan" CHECK (("payments"."interest_on_due_id" IS NOT NULL) = ("payments"."paid_for"::text = 'interest_paid'));--> statement-breakpoint
ALTER TABLE "receipts" ALTER COLUMN "received_for" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "receipts" ALTER COLUMN "received_for" SET DEFAULT 'customer'::text;--> statement-breakpoint
DROP TYPE "public"."received_for";--> statement-breakpoint
CREATE TYPE "public"."received_for" AS ENUM('customer', 'loan_received', 'loan_repaid', 'interest_received', 'capital', 'other_income');--> statement-breakpoint
ALTER TABLE "receipts" ALTER COLUMN "received_for" SET DEFAULT 'customer'::"public"."received_for";--> statement-breakpoint
ALTER TABLE "receipts" ALTER COLUMN "received_for" SET DATA TYPE "public"."received_for" USING "received_for"::"public"."received_for";