// due.ts

import { sql } from "drizzle-orm";
import { check, date, index, integer, pgEnum, pgTable, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";

import { money, percent, timestamps } from "../../utils/common/column-type";

import { lendersTable, lenderTypeEnum } from "../lender/lender";
import { partiesTable } from "../party/party";
import { transactionsTable } from "../transaction/transaction";

// who owes whom: a debtor owes us (a sale on credit), we owe a creditor (a purchase on credit), a loan we gave, a
// loan we took
export const dueKindEnum = pgEnum("due_kind", ["debtor", "creditor", "loan_given", "loan_taken"]);

// how often a loan's interest is paid
export const loanFrequencyEnum = pgEnum("loan_frequency", ["monthly", "quarterly", "half_yearly", "yearly"]);

// how a loan is paid back: interest at its rate with repayments as they come, or a set number of EMIs (a bank's or
// NBFC's only; no rate is asked, many don't say)
export const loanRepaymentEnum = pgEnum("loan_repayment", ["interest", "emi"]);

// one amount owed, to or by a party: made by the transaction that created it (a sale or purchase on credit, the receipt
// a loan came in with, the payment it went out with) or, for one from before the app, by an "old due" transaction
// against Capital. Debtors and creditors are one running amount per party, settled oldest first; a loan is settled by
// picking it. What's left is the amount less its settlements. The party's name and phone are copied as they were
export const duesTable = pgTable(
  "dues",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    kind: dueKindEnum("kind").notNull(),

    // who it's with: a party, or for a bank or NBFC's loan a lender, never both
    partyId: uuid("party_id")
      .references(() => partiesTable.id, { onDelete: "restrict" }),

    lenderId: uuid("lender_id")
      .references(() => lendersTable.id, { onDelete: "restrict" }),

    partyName: varchar("party_name", { length: 150 }).notNull(),

    partyPhone: varchar("party_phone", { length: 20 }),

    // the transaction that made it; its date is the due's date
    transactionId: uuid("transaction_id")
      .notNull()
      .references(() => transactionsTable.id, { onDelete: "restrict" }),

    amount: money("amount").notNull(),

    // when it should be paid by; past it, the due shows as overdue
    dueOn: date("due_on"),

    // a loan only: how it's paid back (none on loans from before this was asked: interest)
    repayment: loanRepaymentEnum("repayment"),

    // an interest loan: % a year (0 = interest-free) and how often the interest is paid
    interestRate: percent("interest_rate"),

    frequency: loanFrequencyEnum("frequency"),

    // a loan we took only: asked when it's registered
    lenderType: lenderTypeEnum("lender_type"),

    // a lender's loan: its account there, and its EMI if it has one
    loanAccountNumber: varchar("loan_account_number", { length: 30 }),

    emiAmount: money("emi_amount"),

    // an EMI loan: how many EMIs pay it back
    emiCount: integer("emi_count"),

    ...timestamps,
  },
  (table) => [
    uniqueIndex("dues_transaction_id_unique").on(table.transactionId),

    index("dues_party_id_idx").on(table.partyId),

    index("dues_lender_id_idx").on(table.lenderId),

    check("dues_party_or_lender", sql`(${table.partyId} IS NULL) <> (${table.lenderId} IS NULL)`),

    check("dues_lender_account", sql`(${table.lenderId} IS NULL) = (${table.loanAccountNumber} IS NULL)`),

    check("dues_emi_on_lender", sql`${table.emiAmount} IS NULL OR (${table.lenderId} IS NOT NULL AND ${table.emiAmount} > 0)`),

    check("dues_amount_positive", sql`${table.amount} > 0`),

    check("dues_lender_on_loan_taken", sql`${table.lenderType} IS NULL OR ${table.kind} = 'loan_taken'`),

    // a loan has its terms: an interest loan its rate and how often, an EMI loan its EMI and how many
    check(
      "dues_loan_terms",
      sql`(${table.kind} IN ('loan_given', 'loan_taken')) = ((${table.interestRate} IS NOT NULL AND ${table.frequency} IS NOT NULL) OR (${table.repayment} = 'emi' AND ${table.emiAmount} IS NOT NULL AND ${table.emiCount} IS NOT NULL))`,
    ),

    // an EMI loan has no rate or interest frequency, and at least one EMI; a count only on an EMI loan
    check(
      "dues_emi_repayment",
      sql`${table.repayment} IS DISTINCT FROM 'emi' OR (${table.interestRate} IS NULL AND ${table.frequency} IS NULL AND ${table.emiCount} > 0)`,
    ),

    check("dues_emi_count_on_emi", sql`${table.emiCount} IS NULL OR ${table.repayment} = 'emi'`),

    check("dues_repayment_on_loan", sql`${table.repayment} IS NULL OR ${table.kind} IN ('loan_given', 'loan_taken')`),

    check("dues_interest_rate_valid", sql`${table.interestRate} IS NULL OR (${table.interestRate} >= 0 AND ${table.interestRate} <= 100)`),
  ],
);

// how much of a due a payment or receipt settled; one payment can settle several dues (oldest first), and a due can
// be settled over several. A cancelled payment's settlements stop counting with it
export const dueSettlementsTable = pgTable(
  "due_settlements",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    dueId: uuid("due_id")
      .notNull()
      .references(() => duesTable.id, { onDelete: "restrict" }),

    transactionId: uuid("transaction_id")
      .notNull()
      .references(() => transactionsTable.id, { onDelete: "restrict" }),

    amount: money("amount").notNull(),

    ...timestamps,
  },
  (table) => [
    uniqueIndex("due_settlements_due_transaction_unique").on(table.dueId, table.transactionId),

    index("due_settlements_transaction_id_idx").on(table.transactionId),

    check("due_settlements_amount_positive", sql`${table.amount} > 0`),
  ],
);

export type DuesType = typeof duesTable.$inferSelect;

export type InsertDuesType = typeof duesTable.$inferInsert;

export type DueSettlementsType = typeof dueSettlementsTable.$inferSelect;

export type InsertDueSettlementsType = typeof dueSettlementsTable.$inferInsert;
