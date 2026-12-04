import { z } from "zod";

import { amountModel, customHeadModel, ledgerNameModel, ledgerSummaryModel } from "../accounts/model";
import { lenderInputModel, updateLenderInputModel } from "../lender/model";
import { companyModel } from "../setting/model";
import { createPayeeInputModel, updatePartyInputModel } from "../party/model";

const idModel = z.string().uuid();

// a ledger made with the entry: its name and the head it sits under (Others is where most new heads, like a provision,
// are first needed)
// An Asset or Liability one may come with its balance on 1 April of this financial year (Income, Expense, Profit and
// Loss start every year at zero)
const newLedgerModel = z
  .object({ name: ledgerNameModel, head: customHeadModel, openingBalance: amountModel.nullable().default(null) })
  .refine((l) => l.openingBalance === null || l.head === "asset" || l.head === "liability", {
    path: ["openingBalance"],
    message: "Only an Asset or Liability ledger has a balance to start with.",
  });

// an entity made with the entry, from its popup: a party or transporter (phone optional), or a bank or NBFC. Nothing
// of it is saved until the entry is, and a failed save leaves none of it behind. Never a landlord
const newEntityModel = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("party"),
    party: createPayeeInputModel,
    // what's between us on 1 April of this financial year: they owe us (debit) or we owe them (credit)
    openingBalance: z.object({ amount: amountModel, side: z.enum(["debit", "credit"]) }).nullable().default(null),
  }),
  z.object({ kind: z.literal("lender"), lender: lenderInputModel }),
]);

export type NewEntityModel = z.infer<typeof newEntityModel>;

export type NewLedgerModel = z.infer<typeof newLedgerModel>;

// a picked entity's details changed in its popup: kept in the form, changed only when the entry is saved
const entityEditModel = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("party"),
    party: updatePartyInputModel,
    // left out, their balance on 1 April stays; null takes it off (it changes only while it's their only entry)
    openingBalance: z.object({ amount: amountModel, side: z.enum(["debit", "credit"]) }).nullable().optional(),
  }),
  z.object({ kind: z.literal("lender"), lender: updateLenderInputModel }),
]);

export type EntityEditModel = z.infer<typeof entityEditModel>;

const dayModel = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

// a lender's loan as Others asks it: its account there (as dues.loan_account_number, 30), then interest (the rate, how
// often, when due back) or EMIs (the EMI and how many), never both. An individual's (a party lending to us) has no
// account and only interest, as a receipt's loan from an individual
const lenderLoanTermsModel = z
  .object({
    loanAccountNumber: z.string().trim().toUpperCase().min(1, "Type the loan account number.").max(30).regex(/^[A-Z0-9/-]+$/, "Letters, digits, / and - only.").nullable().default(null),
    interestRate: z.number().min(0).max(100).multipleOf(0.01).nullable().default(null),
    frequency: z.enum(["monthly", "quarterly", "half_yearly", "yearly"]).nullable().default(null),
    dueOn: dayModel.nullable().default(null),
    emiAmount: amountModel.nullable().default(null),
    emiCount: z.number().int().min(1).max(600).nullable().default(null),
  })
  .refine(
    (l) =>
      l.emiCount !== null
        ? l.emiAmount !== null && l.interestRate === null && l.frequency === null && l.dueOn === null
        : l.emiAmount === null && l.interestRate !== null && l.frequency !== null,
    { message: "A loan has its interest, or its EMIs.", path: ["interestRate"] },
  );

export type LenderLoanTermsModel = z.infer<typeof lenderLoanTermsModel>;

// a lender debited: the loan it settles, one still open, or one from before the app added in the same save (what was
// left on it, the day it was taken, its account and terms)
const settleLoanModel = z
  .object({
    dueId: z.string().uuid().nullable().default(null),
    // the picked loan's terms changed with Edit terms: rewritten when the entry is saved
    terms: lenderLoanTermsModel.nullable().default(null),
    oldLoan: z.object({ amount: amountModel, dated: dayModel, terms: lenderLoanTermsModel }).nullable().default(null),
  })
  .refine((s) => (s.dueId === null) !== (s.oldLoan === null), { message: "Pick the loan, or add it.", path: ["dueId"] })
  .refine((s) => s.terms === null || s.dueId !== null, { message: "Only a picked loan's terms change.", path: ["terms"] });

// a journal entry for anything no other page covers (Others): one ledger (our own head or an entity's) debited and
// another credited with the same amount, each an existing one or a new one made in the same save; dated as a receipt is, with the reason why
// (required, 100 like transactions.remarks)
export const createOtherInputModel = z
  .object({
    // made when the form opened: a second save with it (a retry, a double tap) gets the first one's result
    saveKey: z.string().uuid().nullable().default(null),
    dateTime: z.coerce.date(),
    debitLedgerId: idModel.nullable().default(null),
    newDebitLedger: newLedgerModel.nullable().default(null),
    newDebitEntity: newEntityModel.nullable().default(null),
    debitEntityEdit: entityEditModel.nullable().default(null),
    creditLedgerId: idModel.nullable().default(null),
    newCreditLedger: newLedgerModel.nullable().default(null),
    newCreditEntity: newEntityModel.nullable().default(null),
    creditEntityEdit: entityEditModel.nullable().default(null),
    amount: amountModel,
    remarks: z.string().trim().min(1, "Say why.").max(100),
    // a lender credited: the new loan's account and terms (the amount and day are the entry's)
    newLoan: lenderLoanTermsModel.nullable().default(null),
    // a lender debited: the loan it settles
    settleLoan: settleLoanModel.nullable().default(null),
    // a borrower (any party or employee) debited: the loan we give them, interest only (the amount and day are the entry's)
    newGiven: lenderLoanTermsModel.nullable().default(null),
    // a borrower credited: the loan of theirs it pays back, one still open or one from before the app added in the same save
    settleGiven: settleLoanModel.nullable().default(null),
  })
  .refine((o) => [o.debitLedgerId, o.newDebitLedger, o.newDebitEntity].filter((v) => v !== null).length === 1, { message: "Pick the ledger to debit, or add one.", path: ["debitLedgerId"] })
  .refine((o) => [o.creditLedgerId, o.newCreditLedger, o.newCreditEntity].filter((v) => v !== null).length === 1, { message: "Pick the ledger to credit, or add one.", path: ["creditLedgerId"] })
  .refine((o) => o.debitEntityEdit === null || o.debitLedgerId !== null, { message: "Only a picked entity's details change.", path: ["debitEntityEdit"] })
  .refine((o) => o.creditEntityEdit === null || o.creditLedgerId !== null, { message: "Only a picked entity's details change.", path: ["creditEntityEdit"] })
  // (one lender on both sides is fine when the loans differ: a new loan credited, another settled; checked in the save)
  .refine((o) => !(o.newGiven && o.settleLoan), { message: "The debit gives a loan or settles one, not both.", path: ["newGiven"] })
  .refine((o) => !(o.settleGiven && o.newLoan), { message: "The credit takes a loan or pays one back, not both.", path: ["settleGiven"] })
  .refine((o) => o.debitLedgerId === null || o.debitLedgerId !== o.creditLedgerId || (o.newLoan !== null && o.settleLoan !== null) || (o.newGiven !== null && o.settleGiven !== null), {
    message: "Pick two different ledgers.",
    path: ["creditLedgerId"],
  })
  .refine(
    (o) => !o.newDebitLedger || !o.newCreditLedger || o.newDebitLedger.name.toLowerCase() !== o.newCreditLedger.name.toLowerCase(),
    { message: "Pick two different ledgers.", path: ["newCreditLedger"] },
  );

export type CreateOtherInputModel = z.infer<typeof createOtherInputModel>;

export const otherIdInputModel = z.object({ transactionId: idModel });

export type OtherIdInputModel = z.infer<typeof otherIdInputModel>;

// one entry's own details: the two ledgers as named when it was saved
export const otherModel = z.object({
  transactionId: idModel,
  assignedId: z.string(),
  dateTime: z.date(),
  status: z.enum(["active", "cancelled"]),
  amount: z.number(),
  debit: z.object({ id: idModel, name: z.string() }),
  credit: z.object({ id: idModel, name: z.string() }),
  remarks: z.string().nullable(),
  createdByName: z.string(),
});

export type OtherModel = z.infer<typeof otherModel>;

// what a saved one gives back: it, and the two ledgers with their balances now
export const savedOtherModel = otherModel.extend({ balances: z.array(ledgerSummaryModel) });

export type SavedOtherModel = z.infer<typeof savedOtherModel>;

// a loan a voucher line names: the one this entry made (a new loan, or one from before the app added), or the one it
// settled or wrote off, with its terms and what was left on it after this entry
const voucherLoanModel = z.object({
  action: z.enum(["new", "added", "settles", "writtenOff"]),
  // a loan given or taken, or (an old due, a bad debt) what a party owes us or we owe them
  kind: z.enum(["debtor", "creditor", "loanGiven", "loanTaken"]),
  // its account at a bank or NBFC; any other by the ID of what made it
  name: z.string(),
  repayment: z.enum(["interest", "emi"]).nullable(),
  interestRate: z.number().nullable(),
  frequency: z.enum(["monthly", "quarterly", "half_yearly", "yearly"]).nullable(),
  dueOn: z.string().nullable(),
  emiAmount: z.number().nullable(),
  emiCount: z.number().nullable(),
  // settled or written off: what was left on it once this entry was made
  leftAfter: z.number().nullable(),
});

// one side of the voucher: a ledger, what it is (a party's phone and town, a lender's branch) and the loan it names
const voucherLineModel = z.object({
  side: z.enum(["debit", "credit"]),
  ledgerId: idModel,
  name: z.string(),
  key: z.string().nullable(),
  head: z.string(),
  entity: z.enum(["party", "transporter", "employee", "landlord", "bank", "nbfc"]).nullable(),
  phone: z.string().nullable(),
  city: z.string().nullable(),
  branch: z.string().nullable(),
  amount: z.number(),
  // the loans it names (a bad debt may write off several of a party's)
  loans: z.array(voucherLoanModel),
});

// an Others entry as History shows it (a journal entry, an old due added, or a bad debt written off): its details,
// its lines (debits first) and our details for the printed copy
export const otherVoucherModel = z.object({
  transactionId: idModel,
  assignedId: z.string(),
  kind: z.enum(["journal", "oldDue", "badDebt"]),
  dateTime: z.date(),
  status: z.enum(["active", "cancelled"]),
  total: z.number(),
  remarks: z.string().nullable(),
  createdByName: z.string(),
  lines: z.array(voucherLineModel),
  company: companyModel,
});

export type OtherVoucherModel = z.infer<typeof otherVoucherModel>;
