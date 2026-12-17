import { createHash } from "node:crypto";

import { desc, eq } from "@repo/database";
import { transactionEditLogsTable } from "@repo/database/schema";
import { TRPCError } from "@trpc/server";

import type { Tx } from "../stock/engine";

// a bill as Edit showed it, in one short text: everything the form can change, and what's locked by its returns. The
// same text at Save means nobody else changed it meanwhile
export const editSeen = (shown: unknown) => createHash("sha256").update(JSON.stringify(shown)).digest("hex").slice(0, 32);

// a bill edited by someone else while this form was open: refused (its row locked), and the form asks which changes stay
export function assertEditSeen(seen: string, now: string) {
  if (seen !== now) throw new TRPCError({ code: "CONFLICT", message: "EDIT_CHANGED" });
}

// a transaction's last edit and who made it; null: never edited
export async function lastEditOf(q: Tx, transactionId: string) {
  const [last] = await q
    .select({ at: transactionEditLogsTable.createdAt, byName: transactionEditLogsTable.editedByName })
    .from(transactionEditLogsTable)
    .where(eq(transactionEditLogsTable.transactionId, transactionId))
    .orderBy(desc(transactionEditLogsTable.createdAt))
    .limit(1);
  return last ?? null;
}
