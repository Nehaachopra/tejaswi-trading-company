import { z } from "zod";

import { createOtherInputModel } from "./model";

const idModel = z.string().uuid();

// an Others entry edited (the admin's): its form's own save, over the saved one. Both sides, the amount, the day (within
// its own month) and the narration can change; a side whose loan or due is partly paid back stays as saved
export const editOtherInputModel = z.object({
  transactionId: idModel,
  other: createOtherInputModel,
});

export type EditOtherInputModel = z.infer<typeof editOtherInputModel>;

// a loan's terms as the form takes them
const loanTermsModel = z.object({
  loanAccountNumber: z.string().nullable(),
  repayment: z.enum(["interest", "emi"]).nullable(),
  interestRate: z.number().nullable(),
  frequency: z.enum(["monthly", "quarterly", "half_yearly", "yearly"]).nullable(),
  dueOn: z.string().nullable(),
  emiAmount: z.number().nullable(),
  emiCount: z.number().nullable(),
});

// one side as the edit form opens it: the ledger, how it was picked (a lender, an individual lender, a borrower, or
// itself), the loan it made (its terms) or the one it settled (what's left on it without this entry), and whether it's
// fixed: its loan or due partly paid back (`paidBack`), or the due an old due made or a bad debt wrote off
const sideForEditModel = z.object({
  ledgerId: idModel,
  // its name as History shows it, its own key (a built-in's, named in the reader's language) and Type
  name: z.string(),
  key: z.string().nullable(),
  head: z.string(),
  as: z.enum(["lender", "individual", "borrower"]).nullable(),
  made: loanTermsModel.nullable(),
  // a plain ledger this entry made (moving away from it deletes it, if nothing else used it)
  madeHere: z.boolean(),
  settles: z.object({ dueId: idModel, left: z.number() }).nullable(),
  locked: z.boolean(),
  paidBack: z.number(),
});

// an Others entry as its edit form opens it: what it was saved with, the days it can move to, the most it can be (a bad
// debt: what was left on the dues it wrote off) and why it can't be edited, if it can't
export const otherForEditModel = z.object({
  transactionId: idModel,
  assignedId: z.string(),
  kind: z.enum(["journal", "oldDue", "badDebt"]),
  dateTime: z.date(),
  amount: z.number(),
  remarks: z.string().nullable(),
  debit: sideForEditModel,
  credit: sideForEditModel,
  most: z.number().nullable(),
  dayMin: z.string(),
  dayMax: z.string(),
  editBlockedBy: z.enum(["cancelled"]).nullable(),
});

export type OtherForEditModel = z.infer<typeof otherForEditModel>;
export type SideForEditModel = z.infer<typeof sideForEditModel>;
