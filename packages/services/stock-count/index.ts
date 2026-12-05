import { TRPCError } from "@trpc/server";
import { and, asc, count, db, eq, inArray, sql } from "@repo/database";
import {
  categoriesTable,
  deletedProductsTable,
  godownsTable,
  productPricesTable,
  productsTable,
  stockCountGodownsTable,
  stockCountProductsTable,
  stockCountResolutionsTable,
  stockCountsTable,
  transactionsTable,
  subCategoriesTable,
} from "@repo/database/schema";

import AccountsService from "../accounts";
import type { ActorModel, PostingLine } from "../accounts/model";
import { toPaise } from "../accounts/money";
import StockEngine, { type Tx } from "../stock/engine";
import TransactionService from "../transaction";
import {
  type CountDayInputModel,
  type CountDayModel,
  type CountLineToSettleModel,
  type CountDayStatusModel,
  type CountMonthInputModel,
  type DiscrepancyReason,
  EXCESS_REASONS,
  type ResolveCountLineInputModel,
  type ResolvedCountLineModel,
  SHORTAGE_REASONS,
  type TodayCountModel,
} from "./model";

// today in India, "YYYY-MM-DD"
const indiaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

// the loss ledger each shortage reason posts to
const LOSS_LEDGER = { physical_damage: "damagedGoods", theft: "lossByTheft", other: "stockShortage" } as const;

// a mismatch still waiting: counted differs from the app, and nobody has resolved it
const waiting = sql`${stockCountProductsTable.countedQuantity} <> ${stockCountProductsTable.systemQuantity} and ${stockCountProductsTable.approvedAt} is null`;

// Stock count: the calendar of finished counts (matched, or a mismatch still waiting), today's progress, a day's count
// by godown, and resolving a mismatch. Damage, theft and other post a stock adjustment at weighted average cost against
// Stock (a shortage's loss with its input GST reversed, an excess as a profit) and set the stock to what was counted;
// a sale or purchase nobody recorded waits for that record, which resolves it when saved
export default class StockCountService {
  constructor(
    private readonly accounts = new AccountsService(),
    private readonly transactions = new TransactionService(),
    private readonly stock = new StockEngine(),
  ) {}

  // a month's finished counts, each day matched or mismatched
  async month(input: CountMonthInputModel): Promise<CountDayStatusModel[]> {
    const day = sql<string>`to_char(${stockCountsTable.countDate}, 'YYYY-MM-DD')`;
    const rows = await db
      .select({
        date: day,
        open: sql<number>`count(${stockCountProductsTable.id}) filter (where ${waiting})`,
      })
      .from(stockCountsTable)
      .leftJoin(stockCountProductsTable, eq(stockCountProductsTable.stockCountId, stockCountsTable.id))
      .where(and(eq(stockCountsTable.status, "completed"), sql`to_char(${stockCountsTable.countDate}, 'YYYY-MM') = ${input.month}`))
      .groupBy(stockCountsTable.id)
      .orderBy(asc(stockCountsTable.countDate));
    return rows.map((r) => ({ date: r.date, status: Number(r.open) > 0 ? "mismatched" : "matched" }));
  }

  // today's count: whether it's begun or done, and how many godowns are submitted of the active ones
  async today(): Promise<TodayCountModel> {
    const [[active], [count_]] = await Promise.all([
      db.select({ n: count() }).from(godownsTable).where(eq(godownsTable.isActive, true)),
      db
        .select({ id: stockCountsTable.id, status: stockCountsTable.status })
        .from(stockCountsTable)
        .where(and(eq(stockCountsTable.countDate, indiaToday()), sql`${stockCountsTable.status} <> 'cancelled'`)),
    ]);
    const total = Number(active?.n ?? 0);
    if (!count_) return { status: "none", counted: 0, total };
    const [done] = await db
      .select({ n: count() })
      .from(stockCountGodownsTable)
      .where(and(eq(stockCountGodownsTable.stockCountId, count_.id), eq(stockCountGodownsTable.status, "submitted")));
    const counted = Number(done?.n ?? 0);
    return count_.status === "completed" ? { status: "done", counted, total: Math.max(total, counted) } : { status: "counting", counted, total };
  }

  // a finished count's day: each godown it covered (as named then), matched or not, with every pack size counted
  async day(input: CountDayInputModel): Promise<CountDayModel> {
    const [c] = await db
      .select({ id: stockCountsTable.id })
      .from(stockCountsTable)
      .where(and(eq(stockCountsTable.countDate, input.date), eq(stockCountsTable.status, "completed")));
    if (!c) throw new TRPCError({ code: "NOT_FOUND", message: "No count on this day." });

    // each pack size's parts: from the product, or from deleted_products once it's deleted
    const p = productsTable;
    const d = deletedProductsTable;
    const rows = await db
      .select({
        line: stockCountProductsTable,
        brand: sql<string | null>`coalesce(${p.brand}, ${d.brand})`,
        name: sql<string | null>`case when ${p.id} is not null then ${p.name} else ${d.name} end`,
        categoryName: sql<string | null>`coalesce(${categoriesTable.name}, ${d.categoryName})`,
        subCategoryName: sql<string | null>`coalesce(${subCategoriesTable.name}, ${d.subCategoryName})`,
        packSize: sql<number | null>`coalesce(${p.packSize}, ${d.packSize})`,
        packSizeCode: sql<"KGS" | "LTR" | "BOX" | "PCS" | null>`coalesce(${p.packSizeCode}, ${d.packSizeCode})`,
        packCount: sql<number | null>`coalesce(${p.packCount}, ${d.packCount})`,
        imageUrl: p.imageUrl,
      })
      .from(stockCountProductsTable)
      .leftJoin(p, eq(p.id, stockCountProductsTable.productId))
      .leftJoin(categoriesTable, eq(categoriesTable.id, p.categoryId))
      .leftJoin(subCategoriesTable, eq(subCategoriesTable.id, p.subCategoryId))
      .leftJoin(d, eq(d.id, stockCountProductsTable.productId))
      .where(eq(stockCountProductsTable.stockCountId, c.id))
      .orderBy(asc(stockCountProductsTable.godownName), sql`coalesce(${categoriesTable.name}, ${d.categoryName})`, sql`coalesce(${p.brand}, ${d.brand})`);

    // how each line was cleared, oldest first, with the record's ID as shown
    const lineIds = rows.map((r) => r.line.id);
    const done = lineIds.length
      ? await db
          .select({
            lineId: stockCountResolutionsTable.stockCountProductId,
            how: stockCountResolutionsTable.how,
            quantity: stockCountResolutionsTable.quantity,
            transactionId: stockCountResolutionsTable.transactionId,
            assignedId: transactionsTable.assignedId,
            type: transactionsTable.type,
            remarks: stockCountResolutionsTable.remarks,
          })
          .from(stockCountResolutionsTable)
          .innerJoin(transactionsTable, eq(transactionsTable.id, stockCountResolutionsTable.transactionId))
          .where(inArray(stockCountResolutionsTable.stockCountProductId, lineIds))
          .orderBy(asc(stockCountResolutionsTable.createdAt))
      : [];

    // the godowns in the order they're named, each with its lines
    const godowns = new Map<string, CountDayModel["godowns"][number]>();
    for (const r of rows) {
      const l = r.line;
      const key = l.godownId ?? l.godownName;
      const g = godowns.get(key) ?? { godownId: l.godownId, godownName: l.godownName, matched: true, lines: [] };
      godowns.set(key, g);
      const mismatch = l.countedQuantity !== l.systemQuantity;
      // resolved: a mismatch approved, or one a sale or purchase settled (it matches now, and holds that record)
      const resolved = mismatch && l.approvedAt !== null;
      const resolutions = done
        .filter((d) => d.lineId === l.id)
        .map((d) => ({ how: d.how as DiscrepancyReason, quantity: d.quantity, transactionId: d.transactionId, assignedId: d.assignedId, type: d.type, remarks: d.remarks }));
      const left = resolved ? 0 : Math.abs(l.countedQuantity - l.systemQuantity) - resolutions.reduce((a, r) => a + r.quantity, 0);
      const reason = l.discrepancyReason as DiscrepancyReason | null;
      if (mismatch && !resolved) g.matched = false;
      g.lines.push({
        id: l.id,
        productId: l.productId,
        brand: r.brand,
        name: r.name,
        categoryName: r.categoryName,
        subCategoryName: r.subCategoryName,
        packSize: r.packSize === null ? null : Number(r.packSize),
        packSizeCode: r.packSizeCode,
        packCount: r.packCount === null ? null : Number(r.packCount),
        imageUrl: r.imageUrl,
        systemQuantity: l.systemQuantity,
        countedQuantity: l.countedQuantity,
        reason,
        remarks: l.remarks,
        resolved,
        waitingFor: !mismatch || resolved ? null : reason === "sale_not_recorded" ? "sale" : reason === "purchase_not_recorded" ? "purchase" : null,
        left,
        resolutions,
      });
    }
    return { date: input.date, godowns: [...godowns.values()] };
  }

  // how many of a line's difference are cleared already
  private async cleared(tx: Pick<Tx, "select">, lineId: string) {
    const [r] = await tx
      .select({ n: sql<number>`coalesce(sum(${stockCountResolutionsTable.quantity}), 0)::int` })
      .from(stockCountResolutionsTable)
      .where(eq(stockCountResolutionsTable.stockCountProductId, lineId));
    return Number(r?.n ?? 0);
  }

  // resolve one mismatch (the admin), a part at a time in any order: damage, theft or other post the adjustment for
  // how many they explain and move the stock by that; a sale or purchase not recorded is kept as the reason, and that
  // record (saved next) clears its own part. Resolved once every part adds up to the difference
  async resolve(input: ResolveCountLineInputModel, actor: ActorModel): Promise<ResolvedCountLineModel> {
    return db.transaction(async (tx) => {
      const [l] = await tx.select().from(stockCountProductsTable).where(eq(stockCountProductsTable.id, input.id)).for("update");
      if (!l) throw new TRPCError({ code: "NOT_FOUND", message: "Count line not found." });
      if (l.approvedAt) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Already resolved." });
      const diff = l.countedQuantity - l.systemQuantity;
      if (diff === 0) throw new TRPCError({ code: "BAD_REQUEST", message: "This one matched." });
      // the reason must fit: a shortage's or an excess's
      const fits = diff < 0 ? (SHORTAGE_REASONS as readonly string[]) : (EXCESS_REASONS as readonly string[]);
      if (!fits.includes(input.reason)) throw new TRPCError({ code: "BAD_REQUEST", message: "That reason doesn't fit this difference." });
      // Other says nothing by itself: what happened goes in the remark
      if (input.reason === "other" && !input.remarks) throw new TRPCError({ code: "BAD_REQUEST", message: "Say what happened in the remark." });
      if (!l.godownId) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "This godown is gone." });
      // what's still to clear (a sale or purchase may have cleared some)
      const left = Math.abs(diff) - (await this.cleared(tx, l.id));
      if (left <= 0) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Already resolved." });

      // a sale or purchase nobody recorded: keep the reason; the record resolves it
      if (input.reason === "sale_not_recorded" || input.reason === "purchase_not_recorded") {
        await tx.update(stockCountProductsTable).set({ discrepancyReason: input.reason, remarks: input.remarks }).where(eq(stockCountProductsTable.id, l.id));
        return { resolved: false, recordNext: input.reason === "sale_not_recorded" ? "sale" : "purchase", productId: l.productId };
      }

      // damage, theft or other explain part of what's left, or all of it
      const qty = input.quantity;
      if (qty === null) throw new TRPCError({ code: "BAD_REQUEST", message: "Say how many." });
      if (qty > left) throw new TRPCError({ code: "BAD_REQUEST", message: `Only ${left} are left to resolve.` });

      // the pack size's weighted average cost and GST %
      const [prod] = await tx
        .select({ cost: productsTable.weightedAverageCost, gst: productPricesTable.gstPercent, deletedAt: productsTable.deletedAt })
        .from(productsTable)
        .leftJoin(productPricesTable, eq(productPricesTable.productId, productsTable.id))
        .where(eq(productsTable.id, l.productId));
      if (!prod || prod.deletedAt) throw new TRPCError({ code: "NOT_FOUND", message: "Product not found." });
      if (prod.cost == null) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "This product has no cost yet." });
      if (prod.gst == null) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Set this product's GST % first." });

      // in paise: the goods at cost, and (a shortage) the input GST on that cost reversed
      const cost = toPaise(Number(prod.cost)) * qty;
      const itc = diff < 0 ? Math.round((cost * Number(prod.gst)) / 100) : 0;
      const lines: PostingLine[] = [];
      if (cost > 0) {
        const stockId = await this.accounts.ledgerId(tx, "stock");
        if (diff < 0) {
          // short: the loss up by the cost and the GST reversed; Stock down by the cost, input CGST and SGST by half each
          const cgst = Math.floor(itc / 2);
          lines.push({ ledgerId: await this.accounts.ledgerId(tx, LOSS_LEDGER[input.reason]), side: "debit", amount: (cost + itc) / 100 });
          lines.push({ ledgerId: stockId, side: "credit", amount: cost / 100 });
          if (cgst > 0) lines.push({ ledgerId: await this.accounts.ledgerId(tx, "inputCgst"), side: "credit", amount: cgst / 100 });
          if (itc - cgst > 0) lines.push({ ledgerId: await this.accounts.ledgerId(tx, "inputSgst"), side: "credit", amount: (itc - cgst) / 100 });
        } else {
          // over: Stock up, Stock excess (a profit) up, both by the cost
          lines.push({ ledgerId: stockId, side: "debit", amount: cost / 100 });
          lines.push({ ledgerId: await this.accounts.ledgerId(tx, "stockExcess"), side: "credit", amount: cost / 100 });
        }
      }
      const t = await this.transactions.create(
        tx,
        { type: "stock_adjustment", subType: input.reason, dateTime: new Date(), amount: (cost + itc) / 100, remarks: input.remarks, lines },
        actor,
      );

      // the stock moves by what's left of the difference (so anything sold or bought since still counts)
      await this.stock.apply(tx, [{ productId: l.productId, godownId: l.godownId, delta: diff < 0 ? -qty : qty }]);
      await tx.insert(stockCountResolutionsTable).values({
        stockCountProductId: l.id,
        how: input.reason,
        quantity: qty,
        transactionId: t.id,
        remarks: input.remarks,
        createdById: actor.id,
      });
      // resolved once all of it is; until then the reason and remark are this part's, and the rest waits
      const all = qty === left;
      await tx
        .update(stockCountProductsTable)
        .set(
          all
            ? { discrepancyReason: input.reason, remarks: input.remarks, approvedById: actor.id, approvedAt: new Date(), transactionId: t.id }
            : { discrepancyReason: input.reason, remarks: input.remarks },
        )
        .where(eq(stockCountProductsTable.id, l.id));
      return { resolved: all, recordNext: null, productId: l.productId };
    });
  }

  // a count line a sale or purchase is about to settle (the admin, from Resolve): its pack size, the godown it was
  // counted in, the count's day (the record's date to start with), how many are still to settle (the difference left) and which record does it. Refused unless it's
  // waiting for one
  async line(input: { id: string }): Promise<CountLineToSettleModel> {
    const [row] = await db
      .select({ line: stockCountProductsTable, date: sql<string>`to_char(${stockCountsTable.countDate}, 'YYYY-MM-DD')` })
      .from(stockCountProductsTable)
      .innerJoin(stockCountsTable, eq(stockCountsTable.id, stockCountProductsTable.stockCountId))
      .where(eq(stockCountProductsTable.id, input.id));
    const l = row?.line;
    const kind = l?.discrepancyReason === "sale_not_recorded" ? "sale" : l?.discrepancyReason === "purchase_not_recorded" ? "purchase" : null;
    if (!l || l.approvedAt || !kind || !l.godownId || l.countedQuantity === l.systemQuantity) {
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: "This count isn't waiting for a sale or purchase." });
    }
    const left = Math.abs(l.countedQuantity - l.systemQuantity) - (await this.cleared(db, l.id));
    return { id: l.id, kind, date: row.date, productId: l.productId, godownId: l.godownId, godownName: l.godownName, quantity: left };
  }

  // a sale or purchase saved for a count line waiting for it. It holds only the counted pack size, all of it from (a
  // purchase: into) the counted godown, no more than the difference left. It's kept as one of the line's resolutions;
  // once they add up to the whole difference the line is resolved by this record. Less leaves the rest waiting
  async settleBy(
    tx: Tx,
    lineId: string,
    kind: "sale" | "purchase",
    record: { transactionId: string; lines: { productId: string | null; quantity: number; godowns: { godownId: string; quantity: number }[] }[] },
    actor: ActorModel,
  ) {
    const [l] = await tx.select().from(stockCountProductsTable).where(eq(stockCountProductsTable.id, lineId)).for("update");
    const reason = kind === "sale" ? "sale_not_recorded" : "purchase_not_recorded";
    if (!l || l.approvedAt || l.discrepancyReason !== reason) {
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: `This count isn't waiting for a ${kind}.` });
    }
    const [only, ...more] = record.lines;
    if (!only || more.length || only.productId !== l.productId) {
      throw new TRPCError({ code: "BAD_REQUEST", message: `This ${kind} can hold only the counted item.` });
    }
    if (only.godowns.some((g) => g.godownId !== l.godownId)) {
      throw new TRPCError({ code: "BAD_REQUEST", message: `All of it must be from the counted godown.` });
    }
    const left = Math.abs(l.countedQuantity - l.systemQuantity) - (await this.cleared(tx, l.id));
    if (only.quantity > left) throw new TRPCError({ code: "BAD_REQUEST", message: `Only ${left} can be recorded.` });

    // this record clears its part; once it all is, the line is resolved by it
    await tx.insert(stockCountResolutionsTable).values({
      stockCountProductId: l.id,
      how: reason,
      quantity: only.quantity,
      transactionId: record.transactionId,
      remarks: l.remarks,
      createdById: actor.id,
    });
    if (only.quantity === left) {
      await tx
        .update(stockCountProductsTable)
        .set({ approvedById: actor.id, approvedAt: new Date(), transactionId: record.transactionId })
        .where(eq(stockCountProductsTable.id, l.id));
    }
  }
}
