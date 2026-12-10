import { TRPCError } from "@trpc/server";
import { and, db, eq, inArray, sql } from "@repo/database";
import {
  drawingProductsTable,
  godownsTable,
  productCostHistoryTable,
  productGodownsTable,
  productsTable,
  purchaseOrderProductsTable,
  purchaseProductsTable,
  returnDeliveriesTable,
  saleOrderProductsTable,
  saleProductsTable,
  stockCountProductsTable,
  stockCountResolutionsTable,
  transactionEditLogsTable,
  transactionsTable,
} from "@repo/database/schema";

import AccountsService from "../accounts";
import LedgerEngine from "../accounts/engine";
import type { ActorModel } from "../accounts/model";
import { fromPaise, toPaise } from "../accounts/money";
import type { Tx } from "../stock/engine";
import StockEngine from "../stock/engine";
import TransactionService from "../transaction";
import type { OpeningInputModel, ProductOpeningModel } from "./model";

type Q = Pick<Tx, "select">;

// a pack size's opening stock and its cost, as Add product sets them and Edit product changes them. They stay
// changeable only while no transaction has moved the pack size (godown moves are fine): no purchase, sale, return,
// drawing or stock count adjustment, and no sale or purchase order has it
export default class ProductOpening {
  constructor(
    private readonly accounts = new AccountsService(),
    private readonly transactions = new TransactionService(),
    private readonly stock = new StockEngine(),
    private readonly engine = new LedgerEngine(),
  ) {}

  // some transaction has moved it (a cancelled one too: it moved stock and back)
  async touched(q: Q, productId: string) {
    const one = (from: typeof saleProductsTable | typeof purchaseProductsTable | typeof drawingProductsTable | typeof returnDeliveriesTable) =>
      q.select({ n: sql<number>`1` }).from(from).where(eq(from.productId, productId)).limit(1);
    const [sold, bought, drawn, delivered, counted] = await Promise.all([
      one(saleProductsTable),
      one(purchaseProductsTable),
      one(drawingProductsTable),
      one(returnDeliveriesTable),
      q
        .select({ n: sql<number>`1` })
        .from(stockCountResolutionsTable)
        .innerJoin(stockCountProductsTable, eq(stockCountProductsTable.id, stockCountResolutionsTable.stockCountProductId))
        .where(eq(stockCountProductsTable.productId, productId))
        .limit(1),
    ]);
    return [sold, bought, drawn, delivered, counted].some((r) => r.length > 0);
  }

  // an order has it (its pack size then can't change: the order's packs are counted in it)
  async ordered(q: Q, productId: string) {
    const [s, p] = await Promise.all([
      q.select({ n: sql<number>`1` }).from(saleOrderProductsTable).where(eq(saleOrderProductsTable.productId, productId)).limit(1),
      q.select({ n: sql<number>`1` }).from(purchaseOrderProductsTable).where(eq(purchaseOrderProductsTable.productId, productId)).limit(1),
    ]);
    return s.length > 0 || p.length > 0;
  }

  // its opening stock entry (an Others entry, OT), still standing
  private async entryOf(q: Q, productId: string) {
    const [row] = await q
      .select({ id: transactionsTable.id, amount: transactionsTable.amount, historyId: productCostHistoryTable.id })
      .from(productCostHistoryTable)
      .innerJoin(transactionsTable, eq(transactionsTable.id, productCostHistoryTable.transactionId))
      .where(and(eq(productCostHistoryTable.productId, productId), eq(transactionsTable.subType, "opening_stock"), eq(transactionsTable.status, "active")));
    return row;
  }

  // what Edit product shows: whether the cost and stock can change, the pack size too, the cost a pack and the packs in
  // each godown now (after any moves)
  async forEdit(productId: string): Promise<ProductOpeningModel> {
    const [product] = await db.select({ cost: productsTable.weightedAverageCost }).from(productsTable).where(eq(productsTable.id, productId));
    if (!product) throw new TRPCError({ code: "NOT_FOUND", message: "Product not found." });
    const [touched, ordered, rows] = await Promise.all([
      this.touched(db, productId),
      this.ordered(db, productId),
      db
        .select({ godownId: productGodownsTable.godownId, quantity: productGodownsTable.quantity })
        .from(productGodownsTable)
        .where(and(eq(productGodownsTable.productId, productId), sql`${productGodownsTable.quantity} > 0`)),
    ]);
    return {
      editable: !touched && !ordered,
      sizeEditable: !touched && !ordered,
      cost: product.cost == null ? null : Number(product.cost),
      rows,
    };
  }

  // deleting a pack size nothing but its opening stock has touched (no transaction, no order): its packs leave the
  // godowns and its opening stock entry is cancelled, so the delete can go on
  async clearIn(tx: Tx, productId: string, actor: ActorModel) {
    if ((await this.touched(tx, productId)) || (await this.ordered(tx, productId)))
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Only a pack size with no quantity left can be deleted." });
    const now = await tx
      .select({ godownId: productGodownsTable.godownId, quantity: productGodownsTable.quantity })
      .from(productGodownsTable)
      .where(eq(productGodownsTable.productId, productId));
    await this.stock.apply(tx, now.map((r) => ({ productId, godownId: r.godownId, delta: -r.quantity })));
    const entry = await this.entryOf(tx, productId);
    if (!entry) return;
    await this.engine.erase(tx, entry.id);
    await tx
      .update(transactionsTable)
      .set({ status: "cancelled", cancelledAt: new Date(), cancelledById: actor.id, cancelledByName: actor.name.slice(0, 30), cancelReason: "Product deleted" })
      .where(eq(transactionsTable.id, entry.id));
  }

  // Edit product's save: the packs in each godown become those given (a godown left out goes to 0), the cost becomes
  // the one given, and the opening stock entry is reversed and posted again under its number (made, if there was none
  // yet), its change logged. Inside the details' own save
  async setIn(tx: Tx, productId: string, opening: OpeningInputModel, actor: ActorModel) {
    if ((await this.touched(tx, productId)) || (await this.ordered(tx, productId)))
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: "This pack size has a transaction or an order, so its opening stock can't change." });
    const total = opening.openingStock.reduce((a, r) => a + r.quantity, 0);
    if (total > 0 && opening.cost === undefined) throw new TRPCError({ code: "BAD_REQUEST", message: "Please enter the cost." });

    // the stock: each godown from what it holds now to what's given (the engine refuses an inactive godown taking
    // stock, one being counted, or going below what orders hold)
    const now = await tx
      .select({ godownId: productGodownsTable.godownId, quantity: productGodownsTable.quantity })
      .from(productGodownsTable)
      .where(eq(productGodownsTable.productId, productId));
    const want = new Map(opening.openingStock.map((r) => [r.godownId, r.quantity]));
    const ids = [...new Set([...now.map((r) => r.godownId), ...want.keys()])];
    const added = [...want.keys()].filter((id) => !now.some((r) => r.godownId === id));
    if (added.length > 0) {
      const found = await tx.select({ id: godownsTable.id }).from(godownsTable).where(and(inArray(godownsTable.id, added), eq(godownsTable.isActive, true)));
      if (found.length !== added.length) throw new TRPCError({ code: "NOT_FOUND", message: "A godown isn't there or is inactive." });
    }
    await this.stock.apply(
      tx,
      ids.map((godownId) => ({ productId, godownId, delta: (want.get(godownId) ?? 0) - (now.find((r) => r.godownId === godownId)?.quantity ?? 0) })),
    );

    // the cost: the starting weighted average (none, once taken away)
    const cost = opening.cost === undefined ? null : toPaise(opening.cost);
    await tx.update(productsTable).set({ weightedAverageCost: cost == null ? null : fromPaise(cost) }).where(eq(productsTable.id, productId));

    // the books: Stock debit, Capital credit, packs × cost
    const value = cost == null ? 0 : (cost * total) / 100;
    const lines = async () => {
      const [stockId, capitalId] = await Promise.all([this.accounts.ledgerId(tx, "stock"), this.accounts.ledgerId(tx, "capital")]);
      return value > 0
        ? [
            { ledgerId: stockId, side: "debit" as const, amount: value },
            { ledgerId: capitalId, side: "credit" as const, amount: value },
          ]
        : [];
    };
    const entry = await this.entryOf(tx, productId);
    if (entry) {
      await this.engine.erase(tx, entry.id);
      if (Number(entry.amount) !== value)
        await tx.insert(transactionEditLogsTable).values({
          transactionId: entry.id,
          editedById: actor.id,
          editedByName: actor.name.slice(0, 30),
          changes: [{ field: "total", old: Number(entry.amount), new: value }],
        });
      // no stock left in it: the entry stands at nothing (kept, with its log)
      await tx.update(transactionsTable).set({ amount: fromPaise(toPaise(value)) }).where(eq(transactionsTable.id, entry.id));
      const [at] = await tx.select({ dateTime: transactionsTable.dateTime }).from(transactionsTable).where(eq(transactionsTable.id, entry.id));
      const posted = await lines();
      if (posted.length > 0) await this.engine.post(tx, { transactionId: entry.id, dateTime: at!.dateTime, lines: posted });
      await tx
        .update(productCostHistoryTable)
        .set(cost == null ? { quantityAfter: total } : { weightedAverageCost: fromPaise(cost), quantityAfter: total })
        .where(eq(productCostHistoryTable.id, entry.historyId));
      return;
    }
    // none yet: made as Add product makes it, dated today (only once there's stock)
    if (total === 0 || cost == null) return;
    const t = await this.transactions.create(
      tx,
      { type: "other", subType: "opening_stock", dateTime: new Date(), amount: value, remarks: "Opening stock", lines: await lines() },
      actor,
    );
    await tx.insert(productCostHistoryTable).values({ productId, weightedAverageCost: fromPaise(cost), quantityAfter: total, transactionId: t.id });
  }
}
