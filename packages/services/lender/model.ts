import { z } from "zod";

import { savedOpeningBalanceModel } from "../accounts/model";
import { partyOpeningInputModel } from "../party/model";

const idModel = z.string().uuid();

const PAN = /^$|^[A-Z]{5}\d{4}[A-Z]$/;

const optionalPan = z
  .string()
  .trim()
  .toUpperCase()
  .regex(PAN, "A PAN looks like ABCDE1234F.")
  .transform((v) => (v === "" ? null : v))
  .nullable()
  .default(null);

// a bank's or NBFC's branch: a must
const branchModel = z
  .string()
  .trim()
  .min(1, "Add the branch.")
  .max(100)
  .regex(/^[a-zA-Z .-]*$/, "A branch has only letters, spaces, - and .");

// a lender's name: letters, spaces, & . and - when typed; a bank picked from the directory keeps its own digits,
// brackets, commas and apostrophes ("Bharat Co-operative Bank (Mumbai)")
const lenderNameModel = z
  .string()
  .trim()
  .min(1)
  .max(150)
  .regex(/^[a-zA-Z0-9 &.,'()-]*$/, "A lender's name has only letters, spaces and & . -");

export const lenderTypeOfBankModel = z.enum(["bank", "nbfc"]);

export type LenderTypeOfBankModel = z.infer<typeof lenderTypeOfBankModel>;

// a bank or NBFC: its name and branch, and an NBFC's PAN. Lengths follow lenders: name 150, branch 100, PAN 10
export const lenderInputModel = z.object({
  name: lenderNameModel,
  branch: branchModel,
  type: lenderTypeOfBankModel,
  pan: optionalPan,
});

export type LenderInputModel = z.infer<typeof lenderInputModel>;

// what can change once it has loans: never the type, which their TDS was worked out from
export const updateLenderInputModel = z.object({
  id: idModel,
  name: lenderNameModel,
  branch: branchModel,
  pan: optionalPan,
  // the opening balance of its Bank loans ledger on 1 April (null takes it off); left out, it stays as it is
  openingBalance: partyOpeningInputModel.nullable().optional(),
});

export type UpdateLenderInputModel = z.infer<typeof updateLenderInputModel>;

export const listLendersInputModel = z.object({ includeInactive: z.boolean().default(false) });

export type ListLendersInputModel = z.infer<typeof listLendersInputModel>;

export const setLenderActiveInputModel = z.object({ id: idModel, isActive: z.boolean() });

export type SetLenderActiveInputModel = z.infer<typeof setLenderActiveInputModel>;

export const lenderModel = z.object({
  id: idModel,
  name: z.string(),
  branch: z.string().nullable(),
  type: lenderTypeOfBankModel,
  pan: z.string().nullable(),
  isActive: z.boolean(),
  // its ledger under Bank loans (given in the list)
  ledgerId: idModel.nullable().optional(),
});

export type LenderModel = z.infer<typeof lenderModel>;

export const lenderIdInputModel = z.object({ id: idModel });

export type LenderIdInputModel = z.infer<typeof lenderIdInputModel>;

// one lender read on its own: with the opening balance of its ledger
export const lenderDetailModel = lenderModel.extend({ openingBalance: savedOpeningBalanceModel.nullable() });

export type LenderDetailModel = z.infer<typeof lenderDetailModel>;
