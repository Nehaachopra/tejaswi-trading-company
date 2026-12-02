import { z } from "zod";

import { pickedLedgerModel, receiptKindModel } from "../accounts/model";
import { dueModel } from "../due/model";
import { lenderModel } from "../lender/model";
import { bankModeModel } from "../payment/model";
import { createReceiptInputModel } from "./model";

const idModel = z.string().uuid();

// a receipt edited (the admin's): the receipt form's own save, over the saved receipt. What it was received for, who it
// came from, the amount, where it came in and the TDS stay as saved
export const editReceiptInputModel = z.object({
  transactionId: idModel,
  receipt: createReceiptInputModel,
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
  dayMin: z.string(),
  dayMax: z.string(),
  editBlockedBy: z.enum(["cancelled", "gstFiled"]).nullable(),
});

export type ReceiptForEditModel = z.infer<typeof receiptForEditModel>;
