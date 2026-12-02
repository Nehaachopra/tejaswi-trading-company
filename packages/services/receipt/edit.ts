import { TRPCError } from "@trpc/server";
import { and, asc, db, eq, inArray, ne, sql } from "@repo/database";
import {
  dueSettlementsTable,
  duesTable,
  ledgerEntriesTable,
  ledgersTable,
  lendersTable,
  partiesTable,
  receiptsTable,
  transactionBankDetailsTable,
  transactionEditLogsTable,
  transactionsTable,
} from "@repo/database/schema";

import AccountsService from "../accounts";
import LedgerEngine from "../accounts/engine";
import type { ActorModel, ReceiptKind } from "../accounts/model";
import { toPaise } from "../accounts/money";
import DueService from "../due";
import PartyService from "../party";
import { BANK_MODE_DB, type BankMode } from "../payment/model";
import type { Tx } from "../stock/engine";
import TransactionService from "../transaction";
import ReceiptService from ".";
import { type EditReceiptInputModel, editReceiptInputModel, type ReceiptForEditModel } from "./edit-model";
import { RECEIVED_FOR_DB, type ReceiptIdInputModel } from "./model";

// the kind and how a bank part came in, back from how the database keeps them
const KIND_OF = Object.fromEntries(Object.entries(RECEIVED_FOR_DB).map(([k, v]) => [v, k])) as Record<string, ReceiptKind>;
const MODE_OF = Object.fromEntries(Object.entries(BANK_MODE_DB).map(([k, v]) => [v, k])) as Record<string, BankMode>;

// a moment's day and month, in India
const indiaDay = (at: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(at);
const indiaMonth = (at: Date) => indiaDay(at).slice(0, 7);

// Editing a receipt (the admin's): the receipt form again, over the saved receipt; what it was received for, who it came
// from, the amount, where it came in and the TDS stay. Its old ledger effect is reversed (on its own day), what it
// settled and its rows taken away, and the receipt form's own save writes it again under its own number, on its own
// month's day. A loan received keeps its due, and what's been repaid on it. Each edit is kept in the edit log
export default class ReceiptEditService {
  constructor(
    private readonly accounts = new AccountsService(),
    private readonly transactions = new TransactionService(),
    private readonly parties = new PartyService(accounts),
    private readonly dues = new DueService(accounts, transactions, parties),
    private readonly receipts = new ReceiptService(accounts, transactions, parties),
    private readonly engine = new LedgerEngine(),
  ) {}

  // the receipt's transaction, row and bank parts; locked inside a save
  private async load(q: Tx, transactionId: string, lock: boolean) {
    const base = q.select().from(transactionsTable).where(eq(transactionsTable.id, transactionId));
    const [t] = lock ? await base.for("update") : await base;
    if (!t || t.type !== "receipt") throw new TRPCError({ code: "NOT_FOUND", message: "Receipt not found." });
    const [r] = await q.select().from(receiptsTable).where(eq(receiptsTable.transactionId, t.id));
    if (!r) throw new TRPCError({ code: "NOT_FOUND", message: "Receipt not found." });
    const banks = await q
      .select()
      .from(transactionBankDetailsTable)
      .where(eq(transactionBankDetailsTable.transactionId, t.id))
      .orderBy(asc(transactionBankDetailsTable.createdAt), asc(transactionBankDetailsTable.id));
    return { t, r, banks, kind: KIND_OF[r.receivedFor]! };
  }

  // why it can't be edited, if it can't: cancelled, or a scrap sale in a month whose GSTR-1 is filed
  private async blockedBy(q: Tx, t: typeof transactionsTable.$inferSelect, r: typeof receiptsTable.$inferSelect) {
    if (t.status === "cancelled") return "cancelled" as const;
    if (r.gstRate !== null && (await this.transactions.filed(q, "gstr1", t.dateTime))) return "gstFiled" as const;
    return null;
  }

  // what this receipt did to each ledger, debit as plus, in paise (its edits and their reversals added in)
  private async netOf(q: Tx, transactionId: string) {
    const entries = await q.select().from(ledgerEntriesTable).where(eq(ledgerEntriesTable.transactionId, transactionId));
    const net = new Map<string, number>();
    for (const e of entries) net.set(e.ledgerId, (net.get(e.ledgerId) ?? 0) + (e.transactionType === "debit" ? 1 : -1) * toPaise(e.amount));
    return net;
  }

  // a loan received by this receipt: its due, and what we've repaid on it from other transactions still standing (paise)
  private async loanTaken(q: Tx, transactionId: string) {
    const [due] = await q.select().from(duesTable).where(eq(duesTable.transactionId, transactionId));
    if (!due) return null;
    const [back] = await q
      .select({ paise: sql<string>`coalesce(sum(${dueSettlementsTable.amount}), 0)` })
      .from(dueSettlementsTable)
      .innerJoin(transactionsTable, eq(transactionsTable.id, dueSettlementsTable.transactionId))
      .where(and(eq(dueSettlementsTable.dueId, due.id), ne(dueSettlementsTable.transactionId, transactionId), eq(transactionsTable.status, "active")));
    return { due, repaid: toPaise(back?.paise ?? "0") };
  }

  // a loan received's terms as the edit log keeps them: its rate, how often interest is paid, its due date, its EMIs
  // and the loan's account at a bank or NBFC
  private async termsOf(q: Tx, transactionId: string) {
    const [due] = await q.select().from(duesTable).where(eq(duesTable.transactionId, transactionId));
    return {
      interestRate: due?.interestRate == null ? null : Number(due.interestRate),
      frequency: due?.frequency ?? null,
      dueOn: due?.dueOn ?? null,
      emiCount: due?.emiCount ?? null,
      emiAmount: due?.emiAmount == null ? null : Number(due.emiAmount),
      loanAccountNumber: due?.loanAccountNumber ?? null,
    };
  }

  // a scrap sale's buyer, from what the receipt kept of them: the customer with that name (and phone, when kept)
  private async buyerOf(q: Tx, r: typeof receiptsTable.$inferSelect) {
    if (r.gstRate === null || !r.partyNameSnapshot) return null;
    const [party] = await q
      .select({ id: partiesTable.id })
      .from(partiesTable)
      .where(and(eq(partiesTable.name, r.partyNameSnapshot), r.partyPhoneSnapshot ? eq(partiesTable.phone, r.partyPhoneSnapshot) : undefined))
      .limit(1);
    if (!party) return null;
    return this.accounts.pickedById((await this.accounts.ledgerOf(q, "parties", party.id)).id);
  }

  // where it came in as the edit log keeps it: each bank account with its part, how and its reference
  private placesOf(banks: (typeof transactionBankDetailsTable.$inferSelect)[]) {
    return banks.map((b) => ({ bankDetailsId: b.bankDetailsId, amount: Number(b.amount), mode: MODE_OF[b.mode] ?? null, referenceNumber: b.referenceNumber, name: b.bankNameSnapshot, last4: b.bankAccountLast4Snapshot }));
  }

  // the receipt as the edit form opens it
  async forEdit(input: ReceiptIdInputModel): Promise<ReceiptForEditModel> {
    return db.transaction(async (tx) => {
      const { t, r, banks, kind } = await this.load(tx, input.transactionId, false);
      const net = await this.netOf(tx, t.id);
      const cashId = await this.accounts.ledgerId(tx, "cash");

      // who it came from: a loan given back or its interest names the loan (as it was before this receipt); a bank's or
      // NBFC's loan its lender; the others the ledger, as the picker shows it (capital: none, it has one ledger)
      const loanKind = kind === "loanReturned" || kind === "interestReceived";
      const [settled] = kind === "loanReturned" ? await tx.select({ dueId: dueSettlementsTable.dueId }).from(dueSettlementsTable).where(eq(dueSettlementsTable.transactionId, t.id)) : [];
      const loanId = kind === "interestReceived" ? r.interestOnDueId : (settled?.dueId ?? null);
      const loan = loanKind && loanId ? await this.dues.loanWithout(tx, loanId, t.id) : null;
      const taken = kind === "loanTaken" ? await this.loanTaken(tx, t.id) : null;
      const [lenderRow] = taken?.due.lenderId ? await tx.select().from(lendersTable).where(eq(lendersTable.id, taken.due.lenderId)) : [];
      const from = loanKind || lenderRow || kind === "capital" ? null : await this.accounts.pickedById(r.receivedFromLedgerId);

      // the bank parts as saved, with what each took in (from the ledger: older receipts kept the part on the row)
      const bankLedgers = banks.length
        ? await tx.select({ id: ledgersTable.id, referenceId: ledgersTable.referenceId }).from(ledgersTable).where(and(eq(ledgersTable.referenceTable, "bank_details"), inArray(ledgersTable.referenceId, banks.map((b) => b.bankDetailsId))))
        : [];
      const cameIn = (bankDetailsId: string) => {
        const ledger = bankLedgers.find((l) => l.referenceId === bankDetailsId);
        return ledger ? (net.get(ledger.id) ?? 0) / 100 : 0;
      };

      // its own month, never after today
      const month = indiaMonth(t.dateTime);
      const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
      const today = indiaDay(new Date());
      return {
        transactionId: t.id,
        assignedId: t.assignedId,
        dateTime: t.dateTime,
        receivedFor: kind,
        from,
        loan,
        lender: lenderRow
          ? {
              lender: { id: lenderRow.id, name: lenderRow.name, branch: lenderRow.branch, type: lenderRow.type as "bank" | "nbfc", pan: lenderRow.pan, isActive: lenderRow.isActive },
              loanAccountNumber: taken!.due.loanAccountNumber ?? "",
              emiAmount: taken!.due.emiAmount == null ? null : Number(taken!.due.emiAmount),
            }
          : null,
        loanTerms: taken
          ? {
              interestRate: taken.due.interestRate == null ? null : Number(taken.due.interestRate),
              frequency: taken.due.frequency,
              dueOn: taken.due.dueOn,
              emiCount: taken.due.emiCount,
            }
          : null,
        buyer: await this.buyerOf(tx, r),
        amount: Number(r.amount),
        tdsAmount: r.tdsAmount === null ? 0 : Number(r.tdsAmount),
        tdsRate: r.tdsRate === null ? null : Number(r.tdsRate),
        cashAmount: (net.get(cashId) ?? 0) / 100,
        banks: banks.map((b) => ({ bankDetailsId: b.bankDetailsId, amount: cameIn(b.bankDetailsId) || Number(b.amount), mode: MODE_OF[b.mode] ?? null, referenceNumber: b.referenceNumber })),
        cashReferenceNumber: r.referenceNumber,
        remarks: t.remarks,
        fromEffect: (net.get(r.receivedFromLedgerId) ?? 0) / 100,
        dayMin: `${month}-01`,
        dayMax: last < today ? last : today,
        editBlockedBy: await this.blockedBy(tx, t, r),
      };
    });
  }

  // saves an edit
  async edit(rawInput: EditReceiptInputModel, actor: ActorModel) {
    const input = editReceiptInputModel.parse(rawInput);
    const receipt = input.receipt;
    const transactionId = await db.transaction(async (tx) => {
      const { t, r, banks, kind } = await this.load(tx, input.transactionId, true);
      const blocked = await this.blockedBy(tx, t, r);
      if (blocked === "cancelled") throw new TRPCError({ code: "CONFLICT", message: "This receipt is cancelled." });
      if (blocked === "gstFiled") throw new TRPCError({ code: "PRECONDITION_FAILED", message: "That month's GSTR-1 is filed, so this receipt can't be edited." });
      if (receipt.receivedFor !== kind) throw new TRPCError({ code: "BAD_REQUEST", message: "What it was received for stays as saved." });
      if (indiaMonth(receipt.dateTime) !== indiaMonth(t.dateTime)) throw new TRPCError({ code: "BAD_REQUEST", message: "The date stays in the receipt's own month." });
      // who it came from stays (only their details change): no one new, and the same ledger
      if (receipt.newParty || receipt.newLedger || receipt.newBuyer || receipt.lender?.newLender)
        throw new TRPCError({ code: "BAD_REQUEST", message: "Who it came from stays as saved." });

      // what it was, for the edit log
      const oldNet = await this.netOf(tx, t.id);
      const taken = kind === "loanTaken" ? await this.loanTaken(tx, t.id) : null;
      const before = {
        date: indiaDay(t.dateTime),
        from: r.receivedFromLedgerId,
        receivedFrom: r.receivedFromNameSnapshot,
        total: Number(r.amount),
        tds: r.tdsAmount === null ? 0 : Number(r.tdsAmount),
        receivedIn: this.placesOf(banks),
        cashReference: r.referenceNumber,
        remarks: t.remarks,
        loan: kind === "loanTaken" ? await this.termsOf(tx, t.id) : null,
      };
      const cashId = await this.accounts.ledgerId(tx, "cash");

      // taken away: its ledger effect (on its own day), what it settled, its bank rows and its row
      await this.engine.reverse(tx, { transactionId: t.id, dateTime: t.dateTime });
      await tx.delete(dueSettlementsTable).where(eq(dueSettlementsTable.transactionId, t.id));
      await tx.delete(transactionBankDetailsTable).where(eq(transactionBankDetailsTable.transactionId, t.id));
      await tx.delete(receiptsTable).where(eq(receiptsTable.id, r.id));

      // written again by the receipt form's own save, under its own number
      // (a loan received: its own due is written again in place, so what's been repaid on it, and interest named on it,
      // stay)
      await this.receipts.saveIn(tx, receipt, actor, { id: t.id, assignedId: t.assignedId, loanDueId: taken?.due.id ?? null });

      // the edit log: what changed, from what to what
      const [now] = await tx.select().from(receiptsTable).where(eq(receiptsTable.transactionId, t.id));
      const nowBanks = await tx
        .select()
        .from(transactionBankDetailsTable)
        .where(eq(transactionBankDetailsTable.transactionId, t.id))
        .orderBy(asc(transactionBankDetailsTable.createdAt), asc(transactionBankDetailsTable.id));
      const newNet = await this.netOf(tx, t.id);
      const after = {
        date: indiaDay(receipt.dateTime),
        from: now!.receivedFromLedgerId,
        receivedFrom: now!.receivedFromNameSnapshot,
        total: Number(now!.amount),
        tds: now!.tdsAmount === null ? 0 : Number(now!.tdsAmount),
        receivedIn: this.placesOf(nowBanks),
        cashReference: now!.referenceNumber,
        remarks: receipt.remarks,
        loan: kind === "loanTaken" ? await this.termsOf(tx, t.id) : null,
      };
      // who it came from, the money and the TDS stay as saved: the same amount into the same places (only how it came
      // in and the references change). A wrong amount is cancelled and entered again
      if (after.from !== before.from) throw new TRPCError({ code: "BAD_REQUEST", message: "Who it came from stays as saved." });
      const placesKey = (x: typeof before) =>
        x.receivedIn
          .map((b) => `${b.bankDetailsId}:${toPaise(b.amount)}`)
          .sort()
          .join();
      if (toPaise(after.total) !== toPaise(before.total) || placesKey(after) !== placesKey(before))
        throw new TRPCError({ code: "BAD_REQUEST", message: "The amount and where it came in stay as saved." });
      if (toPaise(after.tds) !== toPaise(before.tds))
        throw new TRPCError({ code: "BAD_REQUEST", message: "The TDS on this receipt stays as saved. Cancel it and enter it again." });
      // the cash part, from the ledger (old receipts' and new): what changed in it shows with Received in
      const cashIn = (net: Map<string, number>) => (net.get(cashId) ?? 0) / 100;
      const changes = [
        { field: "date", old: before.date, new: after.date },
        { field: "receivedFrom", old: before.receivedFrom, new: after.receivedFrom },
        { field: "receivedIn", old: { cash: cashIn(oldNet), banks: before.receivedIn }, new: { cash: cashIn(newNet), banks: after.receivedIn } },
        { field: "cashReference", old: before.cashReference, new: after.cashReference },
        { field: "remarks", old: before.remarks, new: after.remarks },
        // a loan received's terms, each on its own
        { field: "interestRate", old: before.loan?.interestRate ?? null, new: after.loan?.interestRate ?? null },
        { field: "frequency", old: before.loan?.frequency ?? null, new: after.loan?.frequency ?? null },
        { field: "dueOn", old: before.loan?.dueOn ?? null, new: after.loan?.dueOn ?? null },
        { field: "emiCount", old: before.loan?.emiCount ?? null, new: after.loan?.emiCount ?? null },
        { field: "emiAmount", old: before.loan?.emiAmount ?? null, new: after.loan?.emiAmount ?? null },
        { field: "loanAccountNumber", old: before.loan?.loanAccountNumber ?? null, new: after.loan?.loanAccountNumber ?? null },
      ].filter((c) => JSON.stringify(c.old) !== JSON.stringify(c.new));
      // nothing changed: no edit is recorded
      if (changes.length > 0) await tx.insert(transactionEditLogsTable).values({ transactionId: t.id, editedById: actor.id, editedByName: actor.name.slice(0, 30), changes });
      return t.id;
    });
    return { transactionId };
  }
}
