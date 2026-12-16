import { TRPCError } from "@trpc/server";
import { eq } from "@repo/database";
import { ledgersTable } from "@repo/database/schema";

import { toPaise } from "./money";
import type { Tx } from "../stock/engine";

// a save refused because a party's balance changed since the screen read it: the message starts with this, then the
// balance now (₹, debit +, credit −)
export const BALANCE_CHANGED = "BALANCE_CHANGED:";

// a party's account locked inside a save, before its balance is read: another save of theirs (a sale, a receipt, an
// edit) waits till this one is done, then reads what it left, so a due or an advance is never used twice. `seen`: the
// balance the screen showed (₹, owed +, advance −); changed meanwhile, the save is refused with the balance now, to be
// checked before saving again
export async function lockAccount(tx: Tx, ledgerId: string, seen: number | null) {
  const [ledger] = await tx.select().from(ledgersTable).where(eq(ledgersTable.id, ledgerId)).for("update");
  if (!ledger) throw new TRPCError({ code: "NOT_FOUND", message: "Account not found." });
  const now = (ledger.balanceType === "debit" ? 1 : -1) * toPaise(Number(ledger.balance));
  if (seen !== null && now !== toPaise(seen)) throw new TRPCError({ code: "CONFLICT", message: `${BALANCE_CHANGED}${now / 100}` });
  return ledger;
}

// a save the database stopped to break a deadlock (Postgres 40P01): run once more
export async function onceMoreIfDeadlocked<T>(save: () => Promise<T>): Promise<T> {
  try {
    return await save();
  } catch (error) {
    const code = (error as { code?: string; cause?: { code?: string } }).code ?? (error as { cause?: { code?: string } }).cause?.code;
    if (code !== "40P01") throw error;
    return save();
  }
}
