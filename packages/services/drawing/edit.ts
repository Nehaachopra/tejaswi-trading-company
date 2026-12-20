import { TRPCError } from "@trpc/server";
import { asc, db, eq, inArray } from "@repo/database";
import {
  bankDetailsTable,
  drawingProductsTable,
  drawingsTable,
  ledgerEntriesTable,
  ledgersTable,
  productGodownsTable,
  transactionEditLogsTable,
  transactionsTable,
} from "@repo/database/schema";

import AccountsService from "../accounts";
import LedgerEngine from "../accounts/engine";
import type { ActorModel } from "../accounts/model";
import { toPaise } from "../accounts/money";
import StockEngine, { type Tx } from "../stock/engine";
import TransactionService from "../transaction";
import DrawingService from ".";
import { type DrawingForEditModel, type EditDrawingInputModel, editDrawingInputModel } from "./edit-model";
import { type DrawingIdInputModel } from "./model";

// a moment's day and month, in India
const indiaDay = (at: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(at);
const indiaMonth = (at: Date) => indiaDay(at).slice(0, 7);

// what a ledger holds, debit as plus (cash and bank accounts hold a debit balance)
const held = (b: { amount: number; side: "debit" | "credit" } | undefined) => (b ? (b.side === "debit" ? 1 : -1) * b.amount : 0);

// Editing a drawing (the admin's): its form again, over the saved one, money or goods as it was. Goods drawn go back
// into their godowns, its ledger effect is reversed (on its own day) and its rows taken away; then the form's own save
// writes it again under its own number, on its own month's day (goods at today's weighted average cost). Never so
// that cash or an account holds less than nothing today (money already spent from it). Each edit is kept in the edit
// log
export default class DrawingEditService {
  constructor(
    private readonly accounts = new AccountsService(),
    private readonly transactions = new TransactionService(),
    private readonly drawings = new DrawingService(accounts, transactions),
    private readonly engine = new LedgerEngine(),
    private readonly stock = new StockEngine(),
  ) {}

  // the transaction, its drawing row, and goods' parts (each with the godown it came out of); locked inside a save
  private async load(q: Tx, transactionId: string, lock: boolean) {
    const base = q.select().from(transactionsTable).where(eq(transactionsTable.id, transactionId));
    const [t] = lock ? await base.for("update") : await base;
    if (!t || t.type !== "drawing") throw new TRPCError({ code: "NOT_FOUND", message: "Drawing not found." });
    const [d] = await q.select().from(drawingsTable).where(eq(drawingsTable.transactionId, t.id));
    if (!d) throw new TRPCError({ code: "NOT_FOUND", message: "Drawing not found." });
    const parts = await q
      .select({ productId: drawingProductsTable.productId, name: drawingProductsTable.productNameSnapshot, godownId: productGodownsTable.godownId, quantity: drawingProductsTable.quantity })
      .from(drawingProductsTable)
      .innerJoin(productGodownsTable, eq(productGodownsTable.id, drawingProductsTable.productGodownId))
      .where(eq(drawingProductsTable.drawingId, d.id))
      .orderBy(asc(drawingProductsTable.createdAt));
    return { t, d, parts, kind: d.drawingType === "cash" ? ("money" as const) : ("goods" as const) };
  }

  // where money came out of, as the edit log keeps it: its bank and last 4 digits, or Cash
  private async placeOf(q: Tx, bankId: string | null) {
    if (!bankId) return "Cash";
    const [b] = await q.select({ name: bankDetailsTable.bankName, number: bankDetailsTable.accountNumber }).from(bankDetailsTable).where(eq(bankDetailsTable.id, bankId));
    return b ? `${b.name} ••${b.number.slice(-4)}` : null;
  }

  // goods as the edit log keeps them: each pack size with how many ("Sona Masoori 26 kg × 3")
  private goodsOf(parts: { productId: string; name: string; quantity: number }[]) {
    const byProduct = new Map<string, { name: string; quantity: number }>();
    for (const p of parts) {
      const it = byProduct.get(p.productId) ?? { name: p.name, quantity: 0 };
      it.quantity += p.quantity;
      byProduct.set(p.productId, it);
    }
    return [...byProduct.values()].map((it) => `${it.name} × ${it.quantity}`).join(", ") || null;
  }

  // the drawing as its form opens it
  async forEdit(input: DrawingIdInputModel): Promise<DrawingForEditModel> {
    return db.transaction(async (tx) => {
      const { t, d, parts, kind } = await this.load(tx, input.transactionId, false);
      const month = indiaMonth(t.dateTime);
      const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
      const today = indiaDay(new Date());
      const lines = new Map<string, { productId: string; godowns: { godownId: string; quantity: number }[] }>();
      for (const p of parts) {
        const line = lines.get(p.productId) ?? { productId: p.productId, godowns: [] };
        line.godowns.push({ godownId: p.godownId, quantity: p.quantity });
        lines.set(p.productId, line);
      }
      return {
        transactionId: t.id,
        assignedId: t.assignedId,
        dateTime: t.dateTime,
        kind,
        amount: Number(d.total),
        bankDetailsId: d.bankDetailsId,
        referenceNumber: d.referenceNumber,
        lines: [...lines.values()],
        remarks: t.remarks,
        dayMin: `${month}-01`,
        dayMax: last < today ? last : today,
        editBlockedBy: t.status === "cancelled" ? ("cancelled" as const) : null,
      };
    });
  }

  // saves an edit
  async edit(rawInput: EditDrawingInputModel, actor: ActorModel) {
    const input = editDrawingInputModel.parse(rawInput);
    const drawing = input.drawing;
    const transactionId = await db.transaction(async (tx) => {
      const { t, d, parts, kind } = await this.load(tx, input.transactionId, true);
      if (t.status === "cancelled") throw new TRPCError({ code: "CONFLICT", message: "This drawing is cancelled." });
      if (drawing.kind !== kind) throw new TRPCError({ code: "BAD_REQUEST", message: "Money or goods stays as saved." });
      if (indiaMonth(drawing.dateTime) !== indiaMonth(t.dateTime)) throw new TRPCError({ code: "BAD_REQUEST", message: "The date stays in its own month." });

      // what it was, for the edit log, and every ledger it moved
      const before = {
        date: indiaDay(t.dateTime),
        total: Number(d.total),
        drawnFrom: kind === "money" ? await this.placeOf(tx, d.bankDetailsId) : null,
        goods: kind === "goods" ? this.goodsOf(parts) : null,
        reference: d.referenceNumber,
        remarks: t.remarks,
      };
      const ledgersOf = async () =>
        (await tx.select({ id: ledgerEntriesTable.ledgerId }).from(ledgerEntriesTable).where(eq(ledgerEntriesTable.transactionId, t.id))).map((e) => e.id);
      const oldLedgers = await ledgersOf();

      // taken away: goods back into their godowns, its ledger effect (on its own day) and its rows; then written again
      // by the form's own save
      if (parts.length > 0) await this.stock.apply(tx, parts.map((p) => ({ productId: p.productId, godownId: p.godownId, delta: p.quantity })));
      const mark = await this.engine.startEdit(tx, { transactionId: t.id, dateTime: t.dateTime });
      await tx.delete(drawingProductsTable).where(eq(drawingProductsTable.drawingId, d.id));
      await tx.delete(drawingsTable).where(eq(drawingsTable.id, d.id));
      await this.drawings.saveIn(tx, drawing, actor, { id: t.id });
      // the undo and what was posted again: one correction entry, only what changed (a new day: the entries move)
      await this.engine.finishEdit(tx, mark);

      // money already spent can't be taken back: cash and every bank account it moved (before or now) still hold at
      // least nothing today
      const ids = [...new Set([...oldLedgers, ...(await ledgersOf())])];
      const cashId = await this.accounts.ledgerId(tx, "cash");
      const places = ids.length
        ? (await tx.select({ id: ledgersTable.id, referenceTable: ledgersTable.referenceTable, referenceId: ledgersTable.referenceId }).from(ledgersTable).where(inArray(ledgersTable.id, ids))).filter(
            (l) => l.id === cashId || l.referenceTable === "bank_details",
          )
        : [];
      const now = await this.accounts.balances(places.map((l) => l.id), tx);
      const short = places.find((l) => toPaise(held(now.get(l.id)?.today)) < 0);
      if (short)
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: `That money is already spent from ${(await this.placeOf(tx, short.id === cashId ? null : short.referenceId)) ?? "cash"}.` });

      // the edit log: what changed, from what to what
      const [nowRow] = await tx.select().from(drawingsTable).where(eq(drawingsTable.transactionId, t.id));
      const after = {
        date: indiaDay(drawing.dateTime),
        total: Number(nowRow!.total),
        drawnFrom: kind === "money" ? await this.placeOf(tx, drawing.bankDetailsId) : null,
        goods: kind === "goods" ? this.goodsOf((await this.load(tx, t.id, false)).parts) : null,
        reference: drawing.referenceNumber,
        remarks: drawing.remarks,
      };
      const changes = [
        { field: "date", old: before.date, new: after.date },
        { field: "total", old: before.total, new: after.total },
        ...(kind === "money" ? [{ field: "drawnFrom", old: before.drawnFrom, new: after.drawnFrom }] : []),
        ...(kind === "goods" ? [{ field: "goods", old: before.goods, new: after.goods }] : []),
        { field: "reference", old: before.reference, new: after.reference },
        { field: "remarks", old: before.remarks, new: after.remarks },
      ].filter((x) => JSON.stringify(x.old) !== JSON.stringify(x.new));
      if (changes.length > 0) await tx.insert(transactionEditLogsTable).values({ transactionId: t.id, editedById: actor.id, editedByName: actor.name.slice(0, 30), changes });
      return t.id;
    });
    return { transactionId };
  }
}
