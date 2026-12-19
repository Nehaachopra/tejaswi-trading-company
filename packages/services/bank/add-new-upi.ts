import { TRPCError } from "@trpc/server";
import { eq } from "@repo/database";
import { bankUpiIdsTable } from "@repo/database/schema";

import type { Tx } from "../stock/engine";
import type { NewBankUpiIdsModel } from "./new-upi";

// server only (writes to the database), kept apart from new-upi.ts so the browser forms can import that file's rules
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
