import { TRPCError } from "@trpc/server";
import { and, asc, eq, inArray, isNull, not } from "@repo/database";
import { ledgerEntriesTable, ledgersTable } from "@repo/database/schema";

import type { Tx } from "../stock/engine";
import { fromPaise, isAmount, toPaise } from "./money";
import type { Posting, Reversal, Side } from "./model";

type Line = { ledgerId: string; side: Side; paise: number };
// a moment's day in India: an edit's date "changes" only when this does (its time of day may differ)
const indiaDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);
// an edit under way: the transaction, its day before the edit, and the entries it had then
export type EditMark = { transactionId: string; oldDateTime: Date; entryIds: string[] };

// the one path every ledger entry takes: each transaction posts its debit and credit lines here, inside
// its own database transaction, so the record and its entries are saved together or not at all.
// It keeps each ledger's total balance in step and refuses lines that don't balance or touch an
// inactive ledger
export default class LedgerEngine {
  async post(tx: Tx, posting: Posting) {
    if (posting.lines.some((l) => !isAmount(l.amount))) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Amounts are above zero, in rupees and paise." });
    }
    const lines = posting.lines.map((l) => ({ ledgerId: l.ledgerId, side: l.side, paise: toPaise(l.amount) }));
    const total = (side: Side) => lines.filter((l) => l.side === side).reduce((sum, l) => sum + l.paise, 0);
    if (total("debit") === 0 || total("debit") !== total("credit")) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Debits and credits must be equal." });
    }
    await this.write(tx, posting.transactionId, posting.dateTime, lines, { isContra: posting.isContra ?? false, isReversal: false });
  }

  // undoes what a transaction posted, on a cancel or before an edit posts it again: each ledger gets the
  // opposite of its net, dated as given. Inactive ledgers are reversed too
  async reverse(tx: Tx, reversal: Reversal) {
    const entries = await tx.select().from(ledgerEntriesTable).where(eq(ledgerEntriesTable.transactionId, reversal.transactionId));
    const net = new Map<string, number>();
    for (const e of entries) {
      net.set(e.ledgerId, (net.get(e.ledgerId) ?? 0) + (e.transactionType === "debit" ? 1 : -1) * toPaise(e.amount));
    }
    const lines: Line[] = [...net]
      .filter(([, paise]) => paise !== 0)
      .map(([ledgerId, paise]) => ({ ledgerId, side: paise > 0 ? "credit" : "debit", paise: Math.abs(paise) }));
    if (lines.length === 0) return;
    await this.write(tx, reversal.transactionId, reversal.dateTime, lines, { isContra: entries[0]!.isContra, isReversal: true });
  }

  // an edit starts: what the transaction posted is undone (as a cancel would), so the edit's own save can post it again
  // as edited. `finishEdit` then folds the two into one correction entry
  async startEdit(tx: Tx, reversal: Reversal): Promise<EditMark> {
    const entries = await tx.select({ id: ledgerEntriesTable.id }).from(ledgerEntriesTable).where(eq(ledgerEntriesTable.transactionId, reversal.transactionId));
    await this.reverse(tx, reversal);
    return { transactionId: reversal.transactionId, oldDateTime: reversal.dateTime, entryIds: entries.map((e) => e.id) };
  }

  // an edit saved: the undo and the new posting it wrote become one correction entry, only what changed for each ledger
  // ("edited"), on the transaction's day; nothing changed, none. The date changed: every entry it had moves to the new
  // day, its own posting marked "date_changed". The balances already hold the change, so they stay as they are
  async finishEdit(tx: Tx, mark: EditMark) {
    const all = await tx.select().from(ledgerEntriesTable).where(eq(ledgerEntriesTable.transactionId, mark.transactionId));
    const kept = new Set(mark.entryIds);
    const added = all.filter((e) => !kept.has(e.id));
    if (added.length === 0) return;
    // the new posting's day (the undo is on the old one); the same day as before: the entries stay where they are, the
    // correction with them
    const posted = added.filter((e) => !e.isReversal);
    const newDateTime = posted[0]?.dateTime ?? mark.oldDateTime;
    const moved = indiaDay(newDateTime) !== indiaDay(mark.oldDateTime);
    const dateTime = moved ? newDateTime : mark.oldDateTime;
    const net = new Map<string, number>();
    for (const e of added) net.set(e.ledgerId, (net.get(e.ledgerId) ?? 0) + (e.transactionType === "debit" ? 1 : -1) * toPaise(e.amount));
    const lines = [...net]
      .filter(([, paise]) => paise !== 0)
      .map(([ledgerId, paise]) => ({ ledgerId, side: paise > 0 ? ("debit" as const) : ("credit" as const), paise: Math.abs(paise) }));
    await tx.delete(ledgerEntriesTable).where(inArray(ledgerEntriesTable.id, added.map((e) => e.id)));
    // a new day: what it had moves there (its own posting says so; earlier corrections stay "edited")
    if (moved && mark.entryIds.length > 0) {
      await tx.update(ledgerEntriesTable).set({ dateTime }).where(inArray(ledgerEntriesTable.id, mark.entryIds));
      await tx
        .update(ledgerEntriesTable)
        .set({ editNote: "date_changed" })
        .where(and(inArray(ledgerEntriesTable.id, mark.entryIds), isNull(ledgerEntriesTable.editNote), not(ledgerEntriesTable.isReversal)));
    }
    if (lines.length === 0) return;
    await tx.insert(ledgerEntriesTable).values(
      lines.map((l) => ({
        transactionId: mark.transactionId,
        ledgerId: l.ledgerId,
        dateTime,
        amount: fromPaise(l.paise),
        transactionType: l.side,
        isContra: (posted[0] ?? added[0]!).isContra,
        isReversal: false,
        editNote: "edited" as const,
      })),
    );
  }

  // takes a transaction's entries out entirely, putting the balances back. Only for an opening balance being
  // changed or removed while it is the ledger's only entry, so no statement ever showed anything else
  async erase(tx: Tx, transactionId: string) {
    const entries = await tx.select().from(ledgerEntriesTable).where(eq(ledgerEntriesTable.transactionId, transactionId));
    if (entries.length === 0) return;
    const ids = [...new Set(entries.map((e) => e.ledgerId))].sort();
    const ledgers = await tx.select().from(ledgersTable).where(inArray(ledgersTable.id, ids)).orderBy(asc(ledgersTable.id)).for("update");
    const signed = new Map(ledgers.map((l) => [l.id, (l.balanceType === "debit" ? 1 : -1) * toPaise(l.balance)]));
    for (const e of entries) signed.set(e.ledgerId, signed.get(e.ledgerId)! - (e.transactionType === "debit" ? 1 : -1) * toPaise(e.amount));
    await tx.delete(ledgerEntriesTable).where(eq(ledgerEntriesTable.transactionId, transactionId));
    for (const [ledgerId, balance] of signed) {
      await tx
        .update(ledgersTable)
        .set({ balance: fromPaise(Math.abs(balance)), balanceType: balance < 0 ? "credit" : "debit" })
        .where(eq(ledgersTable.id, ledgerId));
    }
  }

  private async write(tx: Tx, transactionId: string, dateTime: Date, lines: Line[], flags: { isContra: boolean; isReversal: boolean }) {
    // lock the ledgers, always in the same order, so two saves touching the same ledgers queue up instead
    // of deadlocking, and the second one adds to what the first left
    const ids = [...new Set(lines.map((l) => l.ledgerId))].sort();
    const ledgers = await tx.select().from(ledgersTable).where(inArray(ledgersTable.id, ids)).orderBy(asc(ledgersTable.id)).for("update");
    if (ledgers.length !== ids.length) throw new TRPCError({ code: "NOT_FOUND", message: "Ledger not found." });
    const inactive = !flags.isReversal && ledgers.find((l) => !l.isActive);
    if (inactive) throw new TRPCError({ code: "PRECONDITION_FAILED", message: `${inactive.name} is inactive.` });

    // each balance after these lines, debit as plus and credit as minus
    const signed = new Map(ledgers.map((l) => [l.id, (l.balanceType === "debit" ? 1 : -1) * toPaise(l.balance)]));
    for (const l of lines) signed.set(l.ledgerId, signed.get(l.ledgerId)! + (l.side === "debit" ? 1 : -1) * l.paise);

    // the entries, then the ledger balances
    await tx.insert(ledgerEntriesTable).values(
      lines.map((l) => ({
        transactionId,
        ledgerId: l.ledgerId,
        dateTime,
        amount: fromPaise(l.paise),
        transactionType: l.side,
        isContra: flags.isContra,
        isReversal: flags.isReversal,
      })),
    );
    for (const [ledgerId, balance] of signed) {
      await tx
        .update(ledgersTable)
        .set({ balance: fromPaise(Math.abs(balance)), balanceType: balance < 0 ? "credit" : "debit" })
        .where(eq(ledgersTable.id, ledgerId));
    }
  }
}
