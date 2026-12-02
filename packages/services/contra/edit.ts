import { TRPCError } from "@trpc/server";
import { db, eq, inArray } from "@repo/database";
import { bankDetailsTable, contrasTable, ledgerEntriesTable, ledgersTable, transactionEditLogsTable, transactionsTable } from "@repo/database/schema";

import AccountsService from "../accounts";
import LedgerEngine from "../accounts/engine";
import type { ActorModel } from "../accounts/model";
import { toPaise } from "../accounts/money";
import type { Tx } from "../stock/engine";
import TransactionService from "../transaction";
import ContraService from ".";
import { type ContraForEditModel, type EditContraInputModel, editContraInputModel } from "./edit-model";
import { type ContraIdInputModel, createContraInputModel } from "./model";

// a moment's day and month, in India
const indiaDay = (at: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(at);
const indiaMonth = (at: Date) => indiaDay(at).slice(0, 7);

// what a ledger holds, debit as plus (cash and bank accounts hold a debit balance)
const held = (b: { amount: number; side: "debit" | "credit" } | undefined) => (b ? (b.side === "debit" ? 1 : -1) * b.amount : 0);

type Kind = "deposit" | "withdrawal";

// Editing a deposit or withdrawal (the admin's): its form again, over the saved one. Its old ledger effect is reversed
// (on its own day), its row taken away, and the form's own save writes it again under its own number, on its own
// month's day. The amount and the account can change, but never so that cash or an account holds less than nothing
// today (money already spent from it). Each edit is kept in the edit log
export default class ContraEditService {
  constructor(
    private readonly accounts = new AccountsService(),
    private readonly transactions = new TransactionService(),
    private readonly contras = new ContraService(accounts, transactions),
    private readonly engine = new LedgerEngine(),
  ) {}

  // the transaction and its contra row; locked inside a save
  private async load(q: Tx, kind: Kind, transactionId: string, lock: boolean) {
    const base = q.select().from(transactionsTable).where(eq(transactionsTable.id, transactionId));
    const [t] = lock ? await base.for("update") : await base;
    if (!t || t.type !== kind) throw new TRPCError({ code: "NOT_FOUND", message: "Not found." });
    const [c] = await q.select().from(contrasTable).where(eq(contrasTable.transactionId, t.id));
    if (!c) throw new TRPCError({ code: "NOT_FOUND", message: "Not found." });
    return { t, c, bankId: (kind === "deposit" ? c.toBankDetailsId : c.fromBankDetailsId)! };
  }

  // a bank account as the edit log keeps it: its bank and last 4 digits
  private async accountOf(q: Tx, bankId: string) {
    const [b] = await q.select({ name: bankDetailsTable.bankName, number: bankDetailsTable.accountNumber }).from(bankDetailsTable).where(eq(bankDetailsTable.id, bankId));
    return b ? `${b.name} ••${b.number.slice(-4)}` : null;
  }

  // the one being edited, as its form opens it
  async forEdit(kind: Kind, input: ContraIdInputModel): Promise<ContraForEditModel> {
    return db.transaction(async (tx) => {
      const { t, c, bankId } = await this.load(tx, kind, input.transactionId, false);
      const month = indiaMonth(t.dateTime);
      const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
      const today = indiaDay(new Date());
      return {
        transactionId: t.id,
        assignedId: t.assignedId,
        dateTime: t.dateTime,
        amount: Number(c.amount),
        bankDetailsId: bankId,
        referenceNumber: c.referenceNumber,
        remarks: t.remarks,
        dayMin: `${month}-01`,
        dayMax: last < today ? last : today,
        editBlockedBy: t.status === "cancelled" ? ("cancelled" as const) : null,
      };
    });
  }

  // saves an edit
  async edit(kind: Kind, rawInput: EditContraInputModel, actor: ActorModel) {
    const input = editContraInputModel.parse(rawInput);
    const contra = createContraInputModel.parse(input.contra);
    const transactionId = await db.transaction(async (tx) => {
      const { t, c, bankId } = await this.load(tx, kind, input.transactionId, true);
      if (t.status === "cancelled") throw new TRPCError({ code: "CONFLICT", message: "This is cancelled." });
      if (indiaMonth(contra.dateTime) !== indiaMonth(t.dateTime)) throw new TRPCError({ code: "BAD_REQUEST", message: "The date stays in its own month." });

      // what it was, for the edit log, and every ledger it moved
      const before = { date: indiaDay(t.dateTime), total: Number(c.amount), account: await this.accountOf(tx, bankId), reference: c.referenceNumber, remarks: t.remarks };
      const oldLedgers = (await tx.select({ id: ledgerEntriesTable.ledgerId }).from(ledgerEntriesTable).where(eq(ledgerEntriesTable.transactionId, t.id))).map((e) => e.id);

      // taken away: its ledger effect (on its own day) and its row; then written again by the form's own save
      await this.engine.reverse(tx, { transactionId: t.id, dateTime: t.dateTime });
      await tx.delete(contrasTable).where(eq(contrasTable.id, c.id));
      await this.contras.saveIn(
        tx,
        kind,
        {
          dateTime: contra.dateTime,
          amount: contra.amount,
          referenceNumber: contra.referenceNumber,
          remarks: contra.remarks,
          fromBankId: kind === "withdrawal" ? contra.bankDetailsId : null,
          toBankId: kind === "deposit" ? contra.bankDetailsId : null,
        },
        actor,
        { id: t.id },
      );

      // money already spent can't be taken back: cash and every account it moved (before or now) still hold at least
      // nothing today
      const ids = [...new Set([...oldLedgers, ...(await tx.select({ id: ledgerEntriesTable.ledgerId }).from(ledgerEntriesTable).where(eq(ledgerEntriesTable.transactionId, t.id))).map((e) => e.id)])];
      const now = await this.accounts.balances(ids, tx);
      const short = ids.find((id) => toPaise(held(now.get(id)?.today)) < 0);
      if (short) {
        const [l] = await tx.select({ referenceId: ledgersTable.referenceId }).from(ledgersTable).where(inArray(ledgersTable.id, [short]));
        const where = l?.referenceId ? await this.accountOf(tx, l.referenceId) : null;
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: `That money is already spent from ${where ?? "cash"}.` });
      }

      // the edit log: what changed, from what to what
      const after = { date: indiaDay(contra.dateTime), total: contra.amount, account: await this.accountOf(tx, contra.bankDetailsId), reference: contra.referenceNumber, remarks: contra.remarks };
      const changes = [
        { field: "date", old: before.date, new: after.date },
        { field: "total", old: before.total, new: after.total },
        { field: kind === "deposit" ? "depositedInto" : "withdrawnFrom", old: before.account, new: after.account },
        { field: "reference", old: before.reference, new: after.reference },
        { field: "remarks", old: before.remarks, new: after.remarks },
      ].filter((x) => JSON.stringify(x.old) !== JSON.stringify(x.new));
      if (changes.length > 0) await tx.insert(transactionEditLogsTable).values({ transactionId: t.id, editedById: actor.id, editedByName: actor.name.slice(0, 30), changes });
      return t.id;
    });
    return { transactionId };
  }
}
