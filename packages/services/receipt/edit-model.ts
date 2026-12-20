import { z } from "zod";

import { amountModel, pickedLedgerModel, receiptKindModel } from "../accounts/model";
import { dueModel } from "../due/model";
import { lenderModel, updateLenderInputModel } from "../lender/model";
import { appOfUpi } from "../bank/upi-handles";
import { partyUpiIdModel, updatePartyInputModel } from "../party/model";
import { bankModeModel, moreBankPartModel } from "../payment/model";
import { createReceiptInputModel } from "./model";

const idModel = z.string().uuid();

// a receipt edited (the admin's): the receipt form's own save, over the saved receipt. What it was received for, who it
// came from and the TDS stay as saved; the amount and where it came in too, except a loan received's
// a loan received's lender's details changed in the edit, saved with it: a person's (their name and phone stay), or a
// bank's or NBFC's (its name stays)
export const editReceiptInputModel = z.object({
  transactionId: idModel,
  // the receipt as the form opened it (its `seen`): edited by someone else meanwhile, this save is refused
  seen: z.string().max(64).nullable().default(null),
  receipt: createReceiptInputModel,
  partyEdit: updatePartyInputModel.nullable().default(null),
  lenderEdit: updateLenderInputModel.omit({ openingBalance: true }).nullable().default(null),
  // a loan received's new amount: the money already in stays where it came in (the receipt is sent as saved), and only
  // the difference moves now, into cash and the banks (more received) or out of them (paid back)
  moved: z
    .object({
      total: amountModel,
      back: z.boolean(),
      cashAmount: z.number().min(0),
      bankParts: z.array(moreBankPartModel).max(5).default([]),
      // paid back by UPI to a lender (a person) with no UPI ID saved: the one typed for it, kept on them for next time
      lenderUpiId: partyUpiIdModel
        .refine((u) => appOfUpi(u) !== null, "That isn't a UPI handle (the part after @).")
        .nullable()
        .default(null),
    })
    .nullable()
    .default(null),
});

export type EditReceiptInputModel = z.infer<typeof editReceiptInputModel>;

// a receipt as its edit form opens it: the answers it was saved with (for the form to start from), what this receipt
// itself put into cash, the banks and on whoever it came from (so the form shows them as they were before it), the days
// it can move to, and why it can't be edited, if it can't
export const receiptForEditModel = z.object({
  transactionId: idModel,
  assignedId: z.string(),
  dateTime: z.date(),
  // shown, never changed
  receivedFor: receiptKindModel,
  // who it came from: the ledger as the picker shows it (balance today), the loan given (what's left before this
  // receipt), or a bank's or NBFC's loan's lender with the loan's account there and its EMI
  from: pickedLedgerModel.nullable(),
  loan: dueModel.nullable(),
  lender: z
    .object({ lender: lenderModel, loanAccountNumber: z.string(), emiAmount: z.number().nullable() })
    .nullable(),
  // a loan received: its terms (interest, or a bank's or NBFC's EMIs)
  loanTerms: z
    .object({
      interestRate: z.number().nullable(),
      frequency: z.enum(["monthly", "quarterly", "half_yearly", "yearly"]).nullable(),
      dueOn: z.string().nullable(),
      emiCount: z.number().nullable(),
    })
    .nullable(),
  // a scrap sale: who bought it, found from what the receipt kept of them
  buyer: pickedLedgerModel.nullable(),
  // what came in, and the TDS they deducted (its rate, the law's)
  amount: z.number(),
  tdsAmount: z.number(),
  tdsRate: z.number().nullable(),
  // where it came in: the cash part, then each bank account with its part, how and its reference, in order
  cashAmount: z.number(),
  banks: z.array(z.object({ bankDetailsId: idModel, amount: z.number(), mode: bankModeModel.nullable(), referenceNumber: z.string().nullable() })),
  cashReferenceNumber: z.string().nullable(),
  remarks: z.string().nullable(),
  // what this receipt did to the ledger it came from (debit as plus): taken off its balance today, the form sees it as
  // it was before this receipt
  fromEffect: z.number(),
  // the days it can be moved to: its own month, never after today
  // a loan received: what's been repaid on it already (its amount can't go below it), and what's left of it today
  loanRepaid: z.number().nullable(),
  loanLeft: z.number().nullable(),
  dayMin: z.string(),
  dayMax: z.string(),
  editBlockedBy: z.enum(["cancelled", "gstFiled"]).nullable(),
  // its last edit as the form opened it: the same at Save means nobody else edited it meanwhile; and who made it
  seen: z.string(),
  lastEdit: z.object({ at: z.date(), byName: z.string() }).nullable(),
});

export type ReceiptForEditModel = z.infer<typeof receiptForEditModel>;
