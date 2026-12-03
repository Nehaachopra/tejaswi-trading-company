import { z } from "zod";

import { amountModel, customHeadModel, ledgerNameModel, ledgerSummaryModel } from "../accounts/model";
import { rentedPlaceInputModel } from "../godown/model";
import { landlordInputModel, updateLandlordInputModel } from "../landlord/model";
import { lenderInputModel, updateLenderInputModel } from "../lender/model";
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

// an entity made with the entry, from its popup: a party or transporter (phone optional), a landlord, or a bank or
// NBFC. Nothing of it is saved until the entry is, and a failed save leaves none of it behind. A landlord comes with the
// place they rent to us (a godown or an office), and any more added in its Edit rent details
const newEntityModel = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("party"),
    party: createPayeeInputModel,
    // what's between us on 1 April of this financial year: they owe us (debit) or we owe them (credit)
    openingBalance: z.object({ amount: amountModel, side: z.enum(["debit", "credit"]) }).nullable().default(null),
  }),
  z.object({
    kind: z.literal("landlord"),
    landlord: landlordInputModel,
    place: rentedPlaceInputModel,
    morePlaces: z.array(rentedPlaceInputModel).max(20).default([]),
    // the rent owed to them on 1 April of this financial year
    openingBalance: amountModel.nullable().default(null),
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
  z.object({ kind: z.literal("landlord"), landlord: updateLandlordInputModel }),
  z.object({ kind: z.literal("lender"), lender: updateLenderInputModel }),
]);

export type EntityEditModel = z.infer<typeof entityEditModel>;

// a picked landlord's places changed in Edit rent details: the ones changed (by id) and the ones added, saved only with
// the entry
const placesEditModel = z.object({
  edits: z.array(z.object({ id: idModel, place: rentedPlaceInputModel })).max(50),
  added: z.array(rentedPlaceInputModel).max(20),
});

export type PlacesEditModel = z.infer<typeof placesEditModel>;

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
    debitPlacesEdit: placesEditModel.nullable().default(null),
    creditLedgerId: idModel.nullable().default(null),
    newCreditLedger: newLedgerModel.nullable().default(null),
    newCreditEntity: newEntityModel.nullable().default(null),
    creditEntityEdit: entityEditModel.nullable().default(null),
    creditPlacesEdit: placesEditModel.nullable().default(null),
    amount: amountModel,
    remarks: z.string().trim().min(1, "Say why.").max(100),
    // a lender credited: the new loan's account and terms (the amount and day are the entry's)
    newLoan: lenderLoanTermsModel.nullable().default(null),
    // a lender debited: the loan it settles
    settleLoan: settleLoanModel.nullable().default(null),
  })
  .refine((o) => [o.debitLedgerId, o.newDebitLedger, o.newDebitEntity].filter((v) => v !== null).length === 1, { message: "Pick the ledger to debit, or add one.", path: ["debitLedgerId"] })
  .refine((o) => [o.creditLedgerId, o.newCreditLedger, o.newCreditEntity].filter((v) => v !== null).length === 1, { message: "Pick the ledger to credit, or add one.", path: ["creditLedgerId"] })
  .refine((o) => o.debitEntityEdit === null || o.debitLedgerId !== null, { message: "Only a picked entity's details change.", path: ["debitEntityEdit"] })
  .refine((o) => o.creditEntityEdit === null || o.creditLedgerId !== null, { message: "Only a picked entity's details change.", path: ["creditEntityEdit"] })
  .refine((o) => o.debitPlacesEdit === null || o.debitLedgerId !== null, { message: "Only a picked landlord's places change.", path: ["debitPlacesEdit"] })
  .refine((o) => o.creditPlacesEdit === null || o.creditLedgerId !== null, { message: "Only a picked landlord's places change.", path: ["creditPlacesEdit"] })
  // (one lender on both sides is fine when the loans differ: a new loan credited, another settled; checked in the save)
  .refine((o) => o.debitLedgerId === null || o.debitLedgerId !== o.creditLedgerId || (o.newLoan !== null && o.settleLoan !== null), {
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
