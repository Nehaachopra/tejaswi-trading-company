import { z } from "zod";

import { createContraInputModel, createTransferInputModel } from "./model";

const idModel = z.string().uuid();

// a deposit or withdrawal edited (the admin's): its form's own save, over the saved one. The amount and the account can
// change (the form confirms first); the day stays in its own month
export const editContraInputModel = z.object({
  transactionId: idModel,
  contra: createContraInputModel,
});

export type EditContraInputModel = z.infer<typeof editContraInputModel>;

// an interbank transfer edited (the admin's): its form's own save, over the saved one. The amount and both accounts can
// change (the form confirms first)
export const editTransferInputModel = z.object({
  transactionId: idModel,
  transfer: createTransferInputModel,
});

export type EditTransferInputModel = z.infer<typeof editTransferInputModel>;

// a deposit, withdrawal or transfer as its edit form opens it: the answers it was saved with, the days it can move to, and why it
// can't be edited, if it can't
export const contraForEditModel = z.object({
  transactionId: idModel,
  assignedId: z.string(),
  dateTime: z.date(),
  amount: z.number(),
  // the bank account it went into (a deposit) or came out of (a withdrawal, a transfer); a transfer's the one it went into
  bankDetailsId: idModel,
  toBankDetailsId: idModel.nullable(),
  referenceNumber: z.string().nullable(),
  remarks: z.string().nullable(),
  // its own month, never after today
  dayMin: z.string(),
  dayMax: z.string(),
  editBlockedBy: z.enum(["cancelled"]).nullable(),
});

export type ContraForEditModel = z.infer<typeof contraForEditModel>;
