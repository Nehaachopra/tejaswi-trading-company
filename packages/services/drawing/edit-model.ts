import { z } from "zod";

import { createDrawingInputModel } from "./model";

const idModel = z.string().uuid();

// a drawing edited (the admin's): its form's own save, over the saved one. Money or goods stays; money's amount and
// where it came from can change (the form confirms first), goods' packs, quantities and godowns too; the day stays in
// its own month
export const editDrawingInputModel = z.object({
  transactionId: idModel,
  drawing: createDrawingInputModel,
});

export type EditDrawingInputModel = z.infer<typeof editDrawingInputModel>;

// a drawing as its edit form opens it: the answers it was saved with, the days it can move to, and why it can't be
// edited, if it can't
export const drawingForEditModel = z.object({
  transactionId: idModel,
  assignedId: z.string(),
  dateTime: z.date(),
  kind: z.enum(["money", "goods"]),
  // money: how much, and the bank account it came out of (null: cash)
  amount: z.number(),
  bankDetailsId: idModel.nullable(),
  referenceNumber: z.string().nullable(),
  // goods: each pack size with how many came out of each godown
  lines: z.array(z.object({ productId: idModel, godowns: z.array(z.object({ godownId: idModel, quantity: z.number() })) })),
  remarks: z.string().nullable(),
  // its own month, never after today
  dayMin: z.string(),
  dayMax: z.string(),
  editBlockedBy: z.enum(["cancelled"]).nullable(),
});

export type DrawingForEditModel = z.infer<typeof drawingForEditModel>;
