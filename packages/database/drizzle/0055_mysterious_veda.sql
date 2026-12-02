CREATE TYPE "public"."loan_repayment" AS ENUM('interest', 'emi');--> statement-breakpoint
ALTER TABLE "dues" DROP CONSTRAINT "dues_loan_terms";--> statement-breakpoint
ALTER TABLE "dues" ADD COLUMN "repayment" "loan_repayment";--> statement-breakpoint
ALTER TABLE "dues" ADD COLUMN "emi_count" integer;--> statement-breakpoint
ALTER TABLE "dues" ADD CONSTRAINT "dues_emi_repayment" CHECK ("dues"."repayment" IS DISTINCT FROM 'emi' OR ("dues"."interest_rate" IS NULL AND "dues"."frequency" IS NULL AND "dues"."emi_count" > 0));--> statement-breakpoint
ALTER TABLE "dues" ADD CONSTRAINT "dues_emi_count_on_emi" CHECK ("dues"."emi_count" IS NULL OR "dues"."repayment" = 'emi');--> statement-breakpoint
ALTER TABLE "dues" ADD CONSTRAINT "dues_repayment_on_loan" CHECK ("dues"."repayment" IS NULL OR "dues"."kind" IN ('loan_given', 'loan_taken'));--> statement-breakpoint
ALTER TABLE "dues" ADD CONSTRAINT "dues_loan_terms" CHECK (("dues"."kind" IN ('loan_given', 'loan_taken')) = (("dues"."interest_rate" IS NOT NULL AND "dues"."frequency" IS NOT NULL) OR ("dues"."repayment" = 'emi' AND "dues"."emi_amount" IS NOT NULL AND "dues"."emi_count" IS NOT NULL)));