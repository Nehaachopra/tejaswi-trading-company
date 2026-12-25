import { TRPCError } from "@trpc/server";
import { and, asc, db, eq, inArray, ne, sql } from "@repo/database";
import {
  dueSettlementsTable,
  duesTable,
  ledgerEntriesTable,
  ledgersTable,
  lendersTable,
  partiesTable,
  partyUpiIdsTable,
  receiptsTable,
  transactionBankDetailsTable,
  transactionEditLogsTable,
  transactionsTable,
} from "@repo/database/schema";

import AccountsService from "../accounts";
import LedgerEngine from "../accounts/engine";
import type { ActorModel, ReceiptKind } from "../accounts/model";
import { fromPaise, toPaise } from "../accounts/money";
import DueService from "../due";
import LenderService from "../lender";
import PartyService from "../party";
import { BANK_MODE_DB, type BankMode } from "../payment/model";
import type { Tx } from "../stock/engine";
import TransactionService from "../transaction";
import { addNewBankUpiIds } from "../bank/add-new-upi";
import { moveBankLines } from "../transaction/bank-lines";
import { assertEditSeen, editSeen, lastEditOf } from "../transaction/edit-seen";
import { settleLedger } from "../transaction/settle";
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
    private readonly lenders = new LenderService(accounts),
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
      // (a loan repaid names its borrower, as a ledger; interest received its loan)
      const loanId = kind === "interestReceived" ? r.interestOnDueId : null;
      const loan = loanKind && loanId ? await this.dues.loanWithout(tx, loanId, t.id) : null;
      const taken = kind === "loanTaken" ? await this.loanTaken(tx, t.id) : null;
      const [lenderRow] = taken?.due.lenderId ? await tx.select().from(lendersTable).where(eq(lendersTable.id, taken.due.lenderId)) : [];
      const from = kind === "interestReceived" || lenderRow || kind === "capital" ? null : await this.accounts.pickedById(r.receivedFromLedgerId);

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
        loanRepaid: taken ? taken.repaid / 100 : null,
        loanLeft: taken ? (toPaise(r.amount) - taken.repaid) / 100 : null,
        dayMin: `${month}-01`,
        dayMax: last < today ? last : today,
        editBlockedBy: await this.blockedBy(tx, t, r),
        ...(await this.seenIn(tx, t.id)),
      };
    });
  }

  // its last edit (none: never edited), and that as one short text the form sends back at Save
  private async seenIn(q: Tx, transactionId: string) {
    const lastEdit = await lastEditOf(q, transactionId);
    return { lastEdit, seen: editSeen(lastEdit?.at.toISOString() ?? null) };
  }

  // saves an edit
  async edit(rawInput: EditReceiptInputModel, actor: ActorModel) {
    const input = editReceiptInputModel.parse(rawInput);
    const receipt = input.receipt;
    const transactionId = await db.transaction(async (tx) => {
      const { t, r, banks, kind } = await this.load(tx, input.transactionId, true);
      const blocked = await this.blockedBy(tx, t, r);
      if (blocked === "cancelled") throw new TRPCError({ code: "CONFLICT", message: "This receipt is cancelled." });
      // edited by someone else since the form opened (its row is locked now): refused, the form asks which changes stay
      if (input.seen !== null) assertEditSeen(input.seen, (await this.seenIn(tx, t.id)).seen);
      if (blocked === "gstFiled") throw new TRPCError({ code: "PRECONDITION_FAILED", message: "That month's GSTR-1 is filed, so this receipt can't be edited." });
      if (receipt.receivedFor !== kind) throw new TRPCError({ code: "BAD_REQUEST", message: "What it was received for stays as saved." });
      if (indiaMonth(receipt.dateTime) !== indiaMonth(t.dateTime)) throw new TRPCError({ code: "BAD_REQUEST", message: "The date stays in the receipt's own month." });
      // who it came from stays (only their details change): no one new, and the same ledger
      if (receipt.newParty || receipt.newLedger || receipt.newBuyer || receipt.lender?.newLender || receipt.oldLoan)
        throw new TRPCError({ code: "BAD_REQUEST", message: "Who it came from stays as saved." });

      // a loan repaid: the same borrower
      if (kind === "loanReturned") {
        const [was] = await tx.select({ referenceId: ledgersTable.referenceId }).from(ledgersTable).where(eq(ledgersTable.id, r.receivedFromLedgerId));
        if (receipt.borrowerId !== was?.referenceId) throw new TRPCError({ code: "BAD_REQUEST", message: "Who it came from stays as saved." });
      }
      // (a person's details changed here come with the edit, as partyEdit, under its own checks)
      if (receipt.partyEdit) throw new TRPCError({ code: "BAD_REQUEST", message: "Their details come with the edit." });

      // what it was, for the edit log
      const oldNet = await this.netOf(tx, t.id);
      const taken = kind === "loanTaken" ? await this.loanTaken(tx, t.id) : null;

      // a loan received's lender's details, or a loan repaid's borrower's, changed in the edit: saved with it
      if (input.partyEdit) {
        const [ledger] = await tx.select({ referenceTable: ledgersTable.referenceTable, referenceId: ledgersTable.referenceId }).from(ledgersTable).where(eq(ledgersTable.id, r.receivedFromLedgerId));
        const personLoan = (kind === "loanTaken" && !taken?.due.lenderId) || kind === "loanReturned";
        if (!personLoan || ledger?.referenceTable !== "parties" || ledger.referenceId !== input.partyEdit.id)
          throw new TRPCError({ code: "BAD_REQUEST", message: "Those details aren't this person's." });
        // (their name and phone stay as saved)
        const [party] = await tx.select({ name: partiesTable.name, phone: partiesTable.phone }).from(partiesTable).where(eq(partiesTable.id, input.partyEdit.id));
        if ((party?.name ?? "") !== input.partyEdit.details.name || (party?.phone ?? "") !== (input.partyEdit.details.phone ?? ""))
          throw new TRPCError({ code: "BAD_REQUEST", message: "Their name and phone stay as saved." });
        await this.parties.updateIn(tx, input.partyEdit, actor);
      }
      if (input.lenderEdit) {
        if (kind !== "loanTaken" || taken?.due.lenderId !== input.lenderEdit.id)
          throw new TRPCError({ code: "BAD_REQUEST", message: "Those details aren't this lender's." });
        const [lender] = await tx.select({ name: lendersTable.name }).from(lendersTable).where(eq(lendersTable.id, input.lenderEdit.id));
        // (its name stays as saved)
        if (lender?.name !== input.lenderEdit.name) throw new TRPCError({ code: "BAD_REQUEST", message: "The lender's name stays as saved." });
        await this.lenders.updateIn(tx, input.lenderEdit);
      }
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

      // a loan received's new amount: the money already in stays where it is (as its ledger has it now, any earlier
      // edit's moves in it), and only the difference moves now, into or out of any cash or bank account
      let money: { ledgerId: string; side: "debit" | "credit"; amount: number }[] | undefined;
      let total = toPaise(before.total);
      if (input.moved) {
        if (kind !== "loanTaken" || !taken) throw new TRPCError({ code: "BAD_REQUEST", message: "The amount stays as saved." });
        const m = input.moved;
        const diff = toPaise(m.total) - total;
        const moving = toPaise(m.cashAmount) + m.bankParts.reduce((a, b) => a + toPaise(b.amount), 0);
        if (toPaise(m.total) < taken.repaid) throw new TRPCError({ code: "BAD_REQUEST", message: `BELOW_REPAID:${taken.repaid / 100}` });
        if (diff === 0 || moving !== Math.abs(diff) || m.back !== diff < 0)
          throw new TRPCError({ code: "BAD_REQUEST", message: "Cash and bank must add up to the difference." });
        total = toPaise(m.total);
      }
      if (kind === "loanTaken") {
        // cash and each bank account as this receipt has moved them, then the difference
        const bankMaster = (await this.accounts.master(tx, "bank")).id;
        const ids = [...oldNet.keys()];
        const bankLedgers = new Set(
          ids.length === 0
            ? []
            : (await tx.select({ id: ledgersTable.id }).from(ledgersTable).where(and(inArray(ledgersTable.id, ids), eq(ledgersTable.ledgerMasterId, bankMaster)))).map((l) => l.id),
        );
        const nets = new Map([...oldNet].filter(([id]) => id === cashId || bankLedgers.has(id)));
        if (input.moved) {
          const sign = input.moved.back ? -1 : 1;
          const add = (id: string, paise: number) => nets.set(id, (nets.get(id) ?? 0) + sign * paise);
          if (input.moved.cashAmount > 0) add(cashId, toPaise(input.moved.cashAmount));
          for (const b of input.moved.bankParts) add(await settleLedger(tx, this.accounts, "bank", b.bankDetailsId), toPaise(b.amount));
        }
        money = [...nets].flatMap(([ledgerId, paise]) =>
          paise === 0 ? [] : [{ ledgerId, side: paise > 0 ? ("debit" as const) : ("credit" as const), amount: Math.abs(paise) / 100 }],
        );
      }

      // taken away: its ledger effect (on its own day), what it settled, its bank rows (a loan received's stay, only
      // the difference moving them) and its row
      const mark = await this.engine.startEdit(tx, { transactionId: t.id, dateTime: t.dateTime });
      await tx.delete(dueSettlementsTable).where(eq(dueSettlementsTable.transactionId, t.id));
      if (kind !== "loanTaken") await tx.delete(transactionBankDetailsTable).where(eq(transactionBankDetailsTable.transactionId, t.id));
      await tx.delete(receiptsTable).where(eq(receiptsTable.id, r.id));

      // written again by the receipt form's own save, under its own number
      // (a loan received: its own due is written again in place, so what's been repaid on it, and interest named on it,
      // stay; its amount the new one, its cash and bank lines as worked out above, and how it was settled kept)
      await this.receipts.saveIn(
        tx,
        kind === "loanTaken"
          ? { ...receipt, amount: total / 100, settledIn: "cash", cashAmount: null, bankDetailsId: null, bankMode: null, referenceNumber: null, moreBankParts: [], bankUpiIds: [] }
          : receipt,
        actor,
        { id: t.id, assignedId: t.assignedId, loanDueId: taken?.due.id ?? null, ...(money ? { money, settledIn: r.settledIn } : {}) },
      );
      // the bank rows: each account's part of the difference added (or taken off)
      if (input.moved) {
        await moveBankLines(tx, t.id, input.moved.bankParts, input.moved.back);
        await addNewBankUpiIds(tx, receipt.bankUpiIds);
        // the lender's UPI ID typed to pay them back: kept on them (a person's; a bank or NBFC keeps none)
        if (input.moved.back && input.moved.lenderUpiId) {
          const [ledger] = await tx.select({ referenceTable: ledgersTable.referenceTable, referenceId: ledgersTable.referenceId }).from(ledgersTable).where(eq(ledgersTable.id, r.receivedFromLedgerId));
          if (ledger?.referenceTable === "parties" && ledger.referenceId)
            await tx.insert(partyUpiIdsTable).values({ partyId: ledger.referenceId, upiId: input.moved.lenderUpiId }).onConflictDoNothing();
        }
      }
      // the undo and what was posted again: one correction entry, only what changed (a new day: the entries move)
      await this.engine.finishEdit(tx, mark);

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
      // in and the references change). A wrong amount is cancelled and entered again. A loan received's amount and where
      // it came in can change, but never below what's been repaid on it
      if (after.from !== before.from) throw new TRPCError({ code: "BAD_REQUEST", message: "Who it came from stays as saved." });
      const placesKey = (x: typeof before) =>
        x.receivedIn
          .map((b) => `${b.bankDetailsId}:${toPaise(b.amount)}`)
          .sort()
          .join();
      // (a loan received's moves only through `moved`: the receipt itself comes as saved)
      // (a loan received's money moves only through `moved`: the receipt itself comes as saved)
      if (toPaise(receipt.amount) !== toPaise(before.total) || (kind !== "loanTaken" && placesKey(after) !== placesKey(before)))
        throw new TRPCError({ code: "BAD_REQUEST", message: "The amount and where it came in stay as saved." });
      if (toPaise(after.tds) !== toPaise(before.tds))
        throw new TRPCError({ code: "BAD_REQUEST", message: "The TDS on this receipt stays as saved. Cancel it and enter it again." });
      // the cash part, from the ledger (old receipts' and new): what changed in it shows with Received in
      const cashIn = (net: Map<string, number>) => (net.get(cashId) ?? 0) / 100;
      const changes = [
        { field: "date", old: before.date, new: after.date },
        { field: "total", old: before.total, new: after.total },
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
