import { eq, inArray } from "@repo/database";
import { bankDetailsTable, transactionBankDetailsTable } from "@repo/database/schema";

import { fromPaise, toPaise } from "../accounts/money";
import { BANK_MODE_DB, type BankMode } from "../payment/model";
import type { Tx } from "../stock/engine";

// money an edit moved through a bank account: how much, and its reference number
export type BankPart = { bankDetailsId: string; amount: number; mode: BankMode; referenceNumber: string | null };

// a sale's or purchase's edit moving more money through the banks (`back`: given back instead). A bill has one line for
// each account: an account already on it takes the new amount on that line, which keeps its own mode and reference (at
// nothing left, the line goes); an account new to the bill gets a line. Returns what moved, for the edit log: there the
// new transfer's own reference is kept
export async function moveBankLines(tx: Tx, transactionId: string, parts: BankPart[], back = false) {
  if (parts.length === 0) return [];
  const lines = await tx.select().from(transactionBankDetailsTable).where(eq(transactionBankDetailsTable.transactionId, transactionId));
  const accounts = await tx
    .select({ id: bankDetailsTable.id, bankName: bankDetailsTable.bankName, accountNumber: bankDetailsTable.accountNumber, ifsc: bankDetailsTable.ifscCode })
    .from(bankDetailsTable)
    .where(inArray(bankDetailsTable.id, parts.map((p) => p.bankDetailsId)));
  const savedAt = Date.now();
  const moved = [];
  for (const [i, p] of parts.entries()) {
    const account = accounts.find((a) => a.id === p.bankDetailsId)!;
    const line = lines.find((l) => l.bankDetailsId === p.bankDetailsId);
    const now = (line ? toPaise(line.amount) : 0) + (back ? -1 : 1) * toPaise(p.amount);
    if (line && now > 0) await tx.update(transactionBankDetailsTable).set({ amount: fromPaise(now) }).where(eq(transactionBankDetailsTable.id, line.id));
    else if (line) await tx.delete(transactionBankDetailsTable).where(eq(transactionBankDetailsTable.id, line.id));
    else if (now > 0)
      await tx.insert(transactionBankDetailsTable).values({
        // (in the order they were picked)
        createdAt: new Date(savedAt + i),
        transactionId,
        bankDetailsId: p.bankDetailsId,
        amount: fromPaise(now),
        mode: BANK_MODE_DB[p.mode],
        referenceNumber: p.referenceNumber,
        bankNameSnapshot: account.bankName.slice(0, 100),
        bankAccountLast4Snapshot: account.accountNumber.slice(-4),
        bankIfscSnapshot: account.ifsc?.slice(0, 11) ?? null,
      });
    moved.push({ bankDetailsId: p.bankDetailsId, name: account.bankName, last4: account.accountNumber.slice(-4), amount: p.amount, referenceNumber: p.referenceNumber });
  }
  return moved;
}
