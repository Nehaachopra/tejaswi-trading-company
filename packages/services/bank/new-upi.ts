import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { eq } from "@repo/database";
import { bankUpiIdsTable } from "@repo/database/schema";

import { partyUpiIdModel } from "../party/model";
import type { Tx } from "../stock/engine";
import { upiProviderModel } from "./model";
import { upiProblem } from "./upi-handles";

// a UPI ID the admin typed, in a transaction, for one of our accounts that had none (for its QR), with the app it's
// in: added to that account with the transaction (a receipt, a sale, a sale's edit, a purchase return). Its handle
// must be one that app uses
export const newBankUpiIdsModel = z
  .array(
    z
      .object({ bankDetailsId: z.string().uuid(), upiId: partyUpiIdModel, provider: upiProviderModel })
      .refine((u) => upiProblem(u.upiId, u.provider) === null, { message: "That handle isn't one this app uses.", path: ["upiId"] }),
  )
  .max(5)
  .default([]);

export type NewBankUpiIdsModel = z.infer<typeof newBankUpiIdsModel>;

// one per account and one each, and only for an account the money came into by UPI
export const newUpisFit = (upis: NewBankUpiIdsModel, byUpi: (bankDetailsId: string) => boolean) =>
  new Set(upis.map((u) => u.bankDetailsId)).size === upis.length &&
  new Set(upis.map((u) => u.upiId)).size === upis.length &&
  upis.every((u) => byUpi(u.bankDetailsId));

// added to their accounts (the account's default when it has no other), unless another account already has one
export async function addNewBankUpiIds(tx: Tx, upis: NewBankUpiIdsModel) {
  for (const u of upis) {
    const [held] = await tx.select({ bankDetailsId: bankUpiIdsTable.bankDetailsId }).from(bankUpiIdsTable).where(eq(bankUpiIdsTable.upiId, u.upiId));
    if (held && held.bankDetailsId !== u.bankDetailsId) throw new TRPCError({ code: "BAD_REQUEST", message: "That UPI ID is on another account." });
    if (!held) {
      const [other] = await tx.select({ id: bankUpiIdsTable.id }).from(bankUpiIdsTable).where(eq(bankUpiIdsTable.bankDetailsId, u.bankDetailsId)).limit(1);
      await tx.insert(bankUpiIdsTable).values({ bankDetailsId: u.bankDetailsId, upiId: u.upiId, provider: u.provider, isDefault: !other });
    }
  }
}
