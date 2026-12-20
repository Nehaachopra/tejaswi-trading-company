import { TRPCError } from "@trpc/server";
import { db, eq, inArray } from "@repo/database";
import { bankDetailsTable, contrasTable, ledgerEntriesTable, ledgersTable, transactionEditLogsTable, transactionsTable } from "@repo/database/schema";

import AccountsService from "../accounts";
import LedgerEngine from "../accounts/engine";
import type { ActorModel } from "../accounts/model";
import { toPaise } from "../accounts/money";
import type { Tx } from "../stock/engine";
import TransactionService from "../transaction";
import ContraService, { type ContraSaveInput } from ".";
import {
  type ContraForEditModel,
  type EditContraInputModel,
  editContraInputModel,
  type EditTransferInputModel,
  editTransferInputModel,
} from "./edit-model";
import { type ContraIdInputModel, type ContraKind } from "./model";

// a moment's day and month, in India
const indiaDay = (at: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(at);
const indiaMonth = (at: Date) => indiaDay(at).slice(0, 7);

// what a ledger holds, debit as plus (cash and bank accounts hold a debit balance)
const held = (b: { amount: number; side: "debit" | "credit" } | undefined) => (b ? (b.side === "debit" ? 1 : -1) * b.amount : 0);

// each kind's accounts as the edit log names them: the one it went into or came out of, a transfer's both
const ACCOUNT_FIELDS: Record<ContraKind, { from: string | null; to: string | null }> = {
  deposit: { from: null, to: "depositedInto" },
  withdrawal: { from: "withdrawnFrom", to: null },
  transfer: { from: "transferredFrom", to: "transferredInto" },
};

// Editing a deposit, withdrawal or interbank transfer (the admin's): its form again, over the saved one. Its old ledger
// effect is reversed (on its own day), its row taken away, and the form's own save writes it again under its own
// number, on its own month's day. The amount and the accounts can change, but never so that cash or an account holds
// less than nothing today (money already spent from it). Each edit is kept in the edit log
export default class ContraEditService {
  constructor(
    private readonly accounts = new AccountsService(),
    private readonly transactions = new TransactionService(),
    private readonly contras = new ContraService(accounts, transactions),
    private readonly engine = new LedgerEngine(),
  ) {}

  // the transaction and its contra row; locked inside a save
  private async load(q: Tx, kind: ContraKind, transactionId: string, lock: boolean) {
    const base = q.select().from(transactionsTable).where(eq(transactionsTable.id, transactionId));
    const [t] = lock ? await base.for("update") : await base;
    if (!t || t.type !== kind) throw new TRPCError({ code: "NOT_FOUND", message: "Not found." });
    const [c] = await q.select().from(contrasTable).where(eq(contrasTable.transactionId, t.id));
    if (!c) throw new TRPCError({ code: "NOT_FOUND", message: "Not found." });
    return { t, c };
  }

  // a bank account as the edit log keeps it: its bank and last 4 digits
  private async accountOf(q: Tx, bankId: string | null) {
    if (!bankId) return null;
    const [b] = await q.select({ name: bankDetailsTable.bankName, number: bankDetailsTable.accountNumber }).from(bankDetailsTable).where(eq(bankDetailsTable.id, bankId));
    return b ? `${b.name} ••${b.number.slice(-4)}` : null;
  }

  // the one being edited, as its form opens it
  async forEdit(kind: ContraKind, input: ContraIdInputModel): Promise<ContraForEditModel> {
    return db.transaction(async (tx) => {
      const { t, c } = await this.load(tx, kind, input.transactionId, false);
      const month = indiaMonth(t.dateTime);
      const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
      const today = indiaDay(new Date());
      return {
        transactionId: t.id,
        assignedId: t.assignedId,
        dateTime: t.dateTime,
        amount: Number(c.amount),
        // the account the form picks first: a deposit's into, a withdrawal's or transfer's out of; a transfer's into
        bankDetailsId: (kind === "deposit" ? c.toBankDetailsId : c.fromBankDetailsId)!,
        toBankDetailsId: kind === "transfer" ? c.toBankDetailsId : null,
        referenceNumber: c.referenceNumber,
        remarks: t.remarks,
        dayMin: `${month}-01`,
        dayMax: last < today ? last : today,
        editBlockedBy: t.status === "cancelled" ? ("cancelled" as const) : null,
      };
    });
  }

  // saves a deposit's or withdrawal's edit
  async edit(kind: "deposit" | "withdrawal", rawInput: EditContraInputModel, actor: ActorModel) {
    const { transactionId, contra } = editContraInputModel.parse(rawInput);
    return this.editWith(kind, transactionId, {
      dateTime: contra.dateTime,
      amount: contra.amount,
      referenceNumber: contra.referenceNumber,
      remarks: contra.remarks,
      fromBankId: kind === "withdrawal" ? contra.bankDetailsId : null,
      toBankId: kind === "deposit" ? contra.bankDetailsId : null,
    }, actor);
  }

  // saves a transfer's edit
  async editTransfer(rawInput: EditTransferInputModel, actor: ActorModel) {
    const { transactionId, transfer } = editTransferInputModel.parse(rawInput);
    return this.editWith("transfer", transactionId, {
      dateTime: transfer.dateTime,
      amount: transfer.amount,
      referenceNumber: transfer.referenceNumber,
      remarks: transfer.remarks,
      fromBankId: transfer.fromBankDetailsId,
      toBankId: transfer.toBankDetailsId,
    }, actor);
  }

  // the edit itself: taken back, written again, checked, and logged
  private async editWith(kind: ContraKind, id: string, save: ContraSaveInput, actor: ActorModel) {
    const transactionId = await db.transaction(async (tx) => {
      const { t, c } = await this.load(tx, kind, id, true);
      if (t.status === "cancelled") throw new TRPCError({ code: "CONFLICT", message: "This is cancelled." });
      if (indiaMonth(save.dateTime) !== indiaMonth(t.dateTime)) throw new TRPCError({ code: "BAD_REQUEST", message: "The date stays in its own month." });

      // what it was, for the edit log, and every ledger it moved
      const before = {
        date: indiaDay(t.dateTime),
        total: Number(c.amount),
        from: await this.accountOf(tx, c.fromBankDetailsId),
        to: await this.accountOf(tx, c.toBankDetailsId),
        reference: c.referenceNumber,
        remarks: t.remarks,
      };
      const ledgersOf = async () =>
        (await tx.select({ id: ledgerEntriesTable.ledgerId }).from(ledgerEntriesTable).where(eq(ledgerEntriesTable.transactionId, t.id))).map((e) => e.id);
      const oldLedgers = await ledgersOf();

      // taken away: its ledger effect (on its own day) and its row; then written again by the form's own save
      const mark = await this.engine.startEdit(tx, { transactionId: t.id, dateTime: t.dateTime });
      await tx.delete(contrasTable).where(eq(contrasTable.id, c.id));
      await this.contras.saveIn(tx, kind, save, actor, { id: t.id });
      // the undo and what was posted again: one correction entry, only what changed (a new day: the entries move)
      await this.engine.finishEdit(tx, mark);

      // money already spent can't be taken back: cash and every account it moved (before or now) still hold at least
      // nothing today
      const ids = [...new Set([...oldLedgers, ...(await ledgersOf())])];
      const now = await this.accounts.balances(ids, tx);
      const short = ids.find((ledgerId) => toPaise(held(now.get(ledgerId)?.today)) < 0);
      if (short) {
        const [l] = await tx.select({ referenceId: ledgersTable.referenceId }).from(ledgersTable).where(inArray(ledgersTable.id, [short]));
        const where = l?.referenceId ? await this.accountOf(tx, l.referenceId) : null;
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: `That money is already spent from ${where ?? "cash"}.` });
      }

      // the edit log: what changed, from what to what
      const after = {
        date: indiaDay(save.dateTime),
        total: save.amount,
        from: await this.accountOf(tx, save.fromBankId),
        to: await this.accountOf(tx, save.toBankId),
        reference: save.referenceNumber,
        remarks: save.remarks,
      };
      const fields = ACCOUNT_FIELDS[kind];
      const changes = [
        { field: "date", old: before.date, new: after.date },
        { field: "total", old: before.total, new: after.total },
        ...(fields.from ? [{ field: fields.from, old: before.from, new: after.from }] : []),
        ...(fields.to ? [{ field: fields.to, old: before.to, new: after.to }] : []),
        { field: "reference", old: before.reference, new: after.reference },
        { field: "remarks", old: before.remarks, new: after.remarks },
      ].filter((x) => JSON.stringify(x.old) !== JSON.stringify(x.new));
      if (changes.length > 0) await tx.insert(transactionEditLogsTable).values({ transactionId: t.id, editedById: actor.id, editedByName: actor.name.slice(0, 30), changes });
      return t.id;
    });
    return { transactionId };
  }
}
