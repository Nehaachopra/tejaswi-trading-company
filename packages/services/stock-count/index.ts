import { TRPCError } from "@trpc/server";
import { and, asc, count, db, eq, gt, inArray, isNull, sql } from "@repo/database";
import {
  categoriesTable,
  deletedProductsTable,
  godownsTable,
  productGodownsTable,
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
import { COUNT_IDLE_MS } from "./lock";

// when a godown being counted unlocks: an hour after its last count; past it, the count is paused
const lockEnd = (touched: Date) => new Date(touched.getTime() + COUNT_IDLE_MS);
const isPaused = (touched: Date) => lockEnd(touched).getTime() <= Date.now();
import TransactionService from "../transaction";
import {
  type AddCountProductInputModel,
  type RemoveCountProductInputModel,
  type CountGodownInputModel,
  type CountingGodownModel,
  type CountingLineModel,
  type SetCountInputModel,
  type TakeCountModel,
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

// a finished day: every godown counted, or closed the next day with some
const FINISHED = ["completed", "partly_completed"] as const;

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

  // a day's count left unfinished is closed the first time counts are looked at on a later day: the godowns
  // submitted that day are kept (partly completed), the rest of its counting is wiped; with none submitted, the day
  // is cancelled
  private async closeEarlierDays(): Promise<void> {
    const today = indiaToday();
    const [stale] = await db
      .select({ id: stockCountsTable.id })
      .from(stockCountsTable)
      .where(and(eq(stockCountsTable.status, "in_progress"), sql`${stockCountsTable.countDate} < ${today}`))
      .limit(1);
    if (!stale) return;
    await db.transaction(async (tx) => {
      const left = await tx
        .select({ id: stockCountsTable.id })
        .from(stockCountsTable)
        .where(and(eq(stockCountsTable.status, "in_progress"), sql`${stockCountsTable.countDate} < ${today}`))
        .for("update");
      for (const c of left) {
        // the godowns never submitted: their counts and their place in the day go
        const unfinished = await tx
          .select({ godownId: stockCountGodownsTable.godownId })
          .from(stockCountGodownsTable)
          .where(and(eq(stockCountGodownsTable.stockCountId, c.id), eq(stockCountGodownsTable.status, "counting")));
        const ids = unfinished.map((u) => u.godownId);
        if (ids.length) {
          await tx.delete(stockCountProductsTable).where(and(eq(stockCountProductsTable.stockCountId, c.id), inArray(stockCountProductsTable.godownId, ids)));
          await tx.delete(stockCountGodownsTable).where(and(eq(stockCountGodownsTable.stockCountId, c.id), inArray(stockCountGodownsTable.godownId, ids)));
        }
        const [kept] = await tx.select({ n: count() }).from(stockCountGodownsTable).where(eq(stockCountGodownsTable.stockCountId, c.id));
        await tx
          .update(stockCountsTable)
          .set({ status: Number(kept?.n ?? 0) > 0 ? "partly_completed" : "cancelled" })
          .where(eq(stockCountsTable.id, c.id));
      }
    });
  }

  // a count typed, added or taken off in a godown: its hour starts again (the lock lasts an hour after the last one)
  private async touch(tx: Tx, rowId: string): Promise<void> {
    await tx.update(stockCountGodownsTable).set({ updatedAt: new Date() }).where(eq(stockCountGodownsTable.id, rowId));
  }

  // a month's finished counts, each day matched or mismatched, and whether only some godowns were counted
  async month(input: CountMonthInputModel): Promise<CountDayStatusModel[]> {
    await this.closeEarlierDays();
    const day = sql<string>`to_char(${stockCountsTable.countDate}, 'YYYY-MM-DD')`;
    const rows = await db
      .select({
        date: day,
        open: sql<number>`count(${stockCountProductsTable.id}) filter (where ${waiting})`,
        status: stockCountsTable.status,
      })
      .from(stockCountsTable)
      .leftJoin(stockCountProductsTable, eq(stockCountProductsTable.stockCountId, stockCountsTable.id))
      .where(and(inArray(stockCountsTable.status, FINISHED), sql`to_char(${stockCountsTable.countDate}, 'YYYY-MM') = ${input.month}`))
      .groupBy(stockCountsTable.id)
      .orderBy(asc(stockCountsTable.countDate));
    return rows.map((r) => ({ date: r.date, status: Number(r.open) > 0 ? "mismatched" : "matched", partial: r.status === "partly_completed" }));
  }

  // today's count: whether it's begun or done, and how many godowns are submitted of the active ones
  async today(): Promise<TodayCountModel> {
    await this.closeEarlierDays();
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
    await this.closeEarlierDays();
    const [c] = await db
      .select({ id: stockCountsTable.id })
      .from(stockCountsTable)
      .where(and(eq(stockCountsTable.countDate, input.date), inArray(stockCountsTable.status, FINISHED)));
    if (!c) throw new TRPCError({ code: "NOT_FOUND", message: "No count on this day." });
    return { date: input.date, godowns: await this.compared(c.id) };
  }

  // a godown submitted today, shown at once as the day page shows it (App, Counted, Difference, Resolve), while the
  // other godowns may still be counted
  async submittedGodown(input: CountGodownInputModel): Promise<CountDayModel["godowns"][number]> {
    const c = await this.todayRow(db);
    const [g] =
      c && c.status !== "cancelled"
        ? await db
            .select({ status: stockCountGodownsTable.status })
            .from(stockCountGodownsTable)
            .where(and(eq(stockCountGodownsTable.stockCountId, c.id), eq(stockCountGodownsTable.godownId, input.godownId)))
        : [];
    if (!c || g?.status !== "submitted") throw new TRPCError({ code: "PRECONDITION_FAILED", message: "This godown isn't submitted yet." });
    const [found] = await this.compared(c.id, input.godownId);
    return found ?? { godownId: input.godownId, godownName: "", matched: true, lines: [] };
  }

  // a count's godowns (or one of them), each with every pack size counted against the app's quantity
  private async compared(countId: string, godownId?: string): Promise<CountDayModel["godowns"]> {
    // each pack size's parts: from the product, or from deleted_products once it's deleted
    const p = productsTable;
    const d = deletedProductsTable;
    const rows = await db
      .select({
        line: stockCountProductsTable,
        subCategoryId: p.subCategoryId,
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
      .where(
        and(eq(stockCountProductsTable.stockCountId, countId), godownId ? eq(stockCountProductsTable.godownId, godownId) : undefined),
      )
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
      // a finished count has every line counted
      const counted = l.countedQuantity ?? 0;
      const mismatch = counted !== l.systemQuantity;
      // resolved: a mismatch approved, or one a sale or purchase settled (it matches now, and holds that record)
      const resolved = mismatch && l.approvedAt !== null;
      const resolutions = done
        .filter((d) => d.lineId === l.id)
        .map((d) => ({ how: d.how as DiscrepancyReason, quantity: d.quantity, transactionId: d.transactionId, assignedId: d.assignedId, type: d.type, remarks: d.remarks }));
      const left = resolved ? 0 : Math.abs(counted - l.systemQuantity) - resolutions.reduce((a, r) => a + r.quantity, 0);
      const reason = l.discrepancyReason as DiscrepancyReason | null;
      if (mismatch && !resolved) g.matched = false;
      g.lines.push({
        id: l.id,
        productId: l.productId,
        subCategoryId: r.subCategoryId,
        brand: r.brand,
        name: r.name,
        categoryName: r.categoryName,
        subCategoryName: r.subCategoryName,
        packSize: r.packSize === null ? null : Number(r.packSize),
        packSizeCode: r.packSizeCode,
        packCount: r.packCount === null ? null : Number(r.packCount),
        imageUrl: r.imageUrl,
        systemQuantity: l.systemQuantity,
        countedQuantity: counted,
        reason,
        remarks: l.remarks,
        resolved,
        waitingFor: !mismatch || resolved ? null : reason === "sale_not_recorded" ? "sale" : reason === "purchase_not_recorded" ? "purchase" : null,
        left,
        resolutions,
      });
    }
    return [...godowns.values()];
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
      if (l.countedQuantity === null) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Not counted yet." });
      const diff = l.countedQuantity - l.systemQuantity;
      if (diff === 0) throw new TRPCError({ code: "BAD_REQUEST", message: "This one matched." });
      // the reason must fit: a shortage's or an excess's
      const fits = diff < 0 ? (SHORTAGE_REASONS as readonly string[]) : (EXCESS_REASONS as readonly string[]);
      if (!fits.includes(input.reason)) throw new TRPCError({ code: "BAD_REQUEST", message: "That reason doesn't fit this difference." });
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
    if (!l || l.approvedAt || !kind || !l.godownId || l.countedQuantity === null || l.countedQuantity === l.systemQuantity) {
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
    if (!l || l.approvedAt || l.discrepancyReason !== reason || l.countedQuantity === null) {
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

  // ---- counting today (any staff) ----

  // today's count row, whatever its state
  private async todayRow(tx: Pick<Tx, "select">, lock = false) {
    const q = tx.select().from(stockCountsTable).where(eq(stockCountsTable.countDate, indiaToday()));
    const [row] = lock ? await q.for("update") : await q;
    return row ?? null;
  }

  // a godown in today's count that is still being counted (refused otherwise). Paused (an hour with no count typed, so
  // it unlocked and stock may have moved) it's refused too, till someone keeps its counts or resets it (`paused`)
  private async countingGodown(tx: Pick<Tx, "select">, godownId: string, paused: "refuse" | "allow" = "refuse") {
    const c = await this.todayRow(tx);
    if (!c || c.status !== "in_progress") throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Today's count isn't going on." });
    const [g] = await tx
      .select()
      .from(stockCountGodownsTable)
      .where(and(eq(stockCountGodownsTable.stockCountId, c.id), eq(stockCountGodownsTable.godownId, godownId)));
    if (!g) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "This godown's count hasn't begun." });
    if (g.status !== "counting") throw new TRPCError({ code: "PRECONDITION_FAILED", message: "This godown is submitted already." });
    if (paused === "refuse" && isPaused(g.updatedAt)) {
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Counting here paused after an hour with no count. Keep the counts or reset first." });
    }
    return { count: c, godown: g };
  }

  // the godowns to count today, by name: not begun, being counted or submitted, with their tags and how many pack
  // sizes each has to count; and the day's count as a whole
  async take(): Promise<TakeCountModel> {
    await this.closeEarlierDays();
    const [godowns, c, held] = await Promise.all([
      db
        .select({ id: godownsTable.id, name: godownsTable.godownName, isMain: godownsTable.isMain, type: godownsTable.type })
        .from(godownsTable)
        .where(eq(godownsTable.isActive, true))
        .orderBy(asc(godownsTable.godownName)),
      this.todayRow(db),
      // pack sizes the app holds in each godown (what a godown not begun will list)
      db
        .select({ godownId: productGodownsTable.godownId, n: count() })
        .from(productGodownsTable)
        .innerJoin(productsTable, eq(productsTable.id, productGodownsTable.productId))
        .where(and(gt(productGodownsTable.quantity, 0), isNull(productsTable.deletedAt)))
        .groupBy(productGodownsTable.godownId),
    ]);
    const live = c && c.status !== "cancelled" ? c : null;
    const [begun, listed] = live
      ? await Promise.all([
          db
            .select({ godownId: stockCountGodownsTable.godownId, status: stockCountGodownsTable.status, updatedAt: stockCountGodownsTable.updatedAt })
            .from(stockCountGodownsTable)
            .where(eq(stockCountGodownsTable.stockCountId, live.id)),
          db
            .select({
              godownId: stockCountProductsTable.godownId,
              n: count(),
              waiting: sql<number>`count(*) filter (where ${waiting})::int`,
            })
            .from(stockCountProductsTable)
            .where(eq(stockCountProductsTable.stockCountId, live.id))
            .groupBy(stockCountProductsTable.godownId),
        ])
      : [[], []];
    const statusOf = new Map(begun.map((b) => [b.godownId, b.status]));
    const touchedAt = new Map(begun.map((b) => [b.godownId, b.updatedAt]));
    const heldIn = new Map(held.map((h) => [h.godownId, Number(h.n)]));
    const listedIn = new Map(listed.map((l) => [l.godownId, Number(l.n)]));
    const waitingIn = new Map(listed.map((l) => [l.godownId, Number(l.waiting)]));
    return {
      status: !live ? "none" : live.status === "completed" ? "done" : "counting",
      godowns: godowns.map((g) => {
        const status = statusOf.get(g.id) ?? "not_started";
        return {
          godownId: g.id,
          godownName: g.name,
          isMain: g.isMain,
          type: g.type,
          items: status === "not_started" ? (heldIn.get(g.id) ?? 0) : (listedIn.get(g.id) ?? 0),
          status,
          lockedUntil: status === "counting" ? lockEnd(touchedAt.get(g.id)!) : null,
          mismatched: status === "submitted" && (waitingIn.get(g.id) ?? 0) > 0,
        };
      }),
    };
  }

  // begin counting a godown, as its first count is typed (already begun: nothing to do); today's count begins with the
  // first godown. The godown is locked from now till it is submitted or cancelled (or an hour passes with no count
  // typed): every pack size the app holds there is listed, counted empty, with the app's quantity
  private async begin(tx: Tx, godownId: string, actor: ActorModel): Promise<void> {
      // the godown held first, so a sale or move saving into it right now finishes before its lock begins
      const [godown] = await tx.select().from(godownsTable).where(eq(godownsTable.id, godownId)).for("update");
      if (!godown) throw new TRPCError({ code: "NOT_FOUND", message: "Godown not found." });
      if (!godown.isActive) throw new TRPCError({ code: "PRECONDITION_FAILED", message: `${godown.godownName} is inactive.` });

      // today's count: begun now, begun again after a cancel, or going on; a finished day takes no more
      const found = await this.todayRow(tx, true);
      if (found?.status === "completed") throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Today's count is done." });
      const [c] = !found
        ? await tx.insert(stockCountsTable).values({ countDate: indiaToday(), countedBy: actor.id }).returning()
        : found.status === "cancelled"
          ? await tx.update(stockCountsTable).set({ status: "in_progress", countedBy: actor.id }).where(eq(stockCountsTable.id, found.id)).returning()
          : [found];
      if (!c) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Couldn't begin the count." });

      // already begun: carry on with it
      const [begun] = await tx
        .select({ id: stockCountGodownsTable.id })
        .from(stockCountGodownsTable)
        .where(and(eq(stockCountGodownsTable.stockCountId, c.id), eq(stockCountGodownsTable.godownId, godown.id)));
      if (begun) return;

      // note the godown as being counted, then list what the app holds there (the app's quantity is noted again at
      // Submit, which is what the count is compared with)
      await tx.insert(stockCountGodownsTable).values({ stockCountId: c.id, godownId: godown.id, godownName: godown.godownName });
      await this.listHeld(tx, c.id, godown.id, godown.godownName);
  }

  // pack sizes the app holds in a godown being counted that aren't on its list yet (all of them when it begins; later,
  // what a purchase, return or move brought in meanwhile): listed, counted empty
  private async listHeld(tx: Tx, countId: string, godownId: string, godownName: string): Promise<void> {
    const held = await tx
      .select({ productId: productGodownsTable.productId, quantity: productGodownsTable.quantity })
      .from(productGodownsTable)
      .innerJoin(productsTable, eq(productsTable.id, productGodownsTable.productId))
      .where(
        and(
          eq(productGodownsTable.godownId, godownId),
          gt(productGodownsTable.quantity, 0),
          isNull(productsTable.deletedAt),
          sql`not exists (select 1 from ${stockCountProductsTable} where ${stockCountProductsTable.stockCountId} = ${countId} and ${stockCountProductsTable.godownId} = ${godownId} and ${stockCountProductsTable.productId} = ${productGodownsTable.productId})`,
        ),
      );
    if (!held.length) return;
    await tx
      .insert(stockCountProductsTable)
      .values(
        held.map((h) => ({ stockCountId: countId, godownId, godownName, productId: h.productId, systemQuantity: h.quantity, countedQuantity: null })),
      )
      .onConflictDoNothing();
  }

  // a godown to count today: once begun, its pack sizes with what's typed so far; not begun yet, the pack sizes the app
  // holds there, all empty (begun by the first count typed). Never the app's quantity
  async godown(input: CountGodownInputModel): Promise<CountingGodownModel> {
    await this.closeEarlierDays();
    const [godown] = await db.select({ name: godownsTable.godownName }).from(godownsTable).where(eq(godownsTable.id, input.godownId));
    if (!godown) throw new TRPCError({ code: "NOT_FOUND", message: "Godown not found." });
    const c = await this.todayRow(db);
    const [g] =
      c && c.status !== "cancelled"
        ? await db
            .select()
            .from(stockCountGodownsTable)
            .where(and(eq(stockCountGodownsTable.stockCountId, c.id), eq(stockCountGodownsTable.godownId, input.godownId)))
        : [];
    const p = productsTable;
    const cols = {
      productId: p.id,
      subCategoryId: p.subCategoryId,
      brand: p.brand,
      name: p.name,
      categoryName: categoriesTable.name,
      subCategoryName: subCategoriesTable.name,
      packSize: p.packSize,
      packSizeCode: p.packSizeCode,
      packCount: p.packCount,
      imageUrl: p.imageUrl,
    };
    const order = [asc(categoriesTable.name), asc(p.brand), asc(p.name), asc(p.packSize)] as const;
    const rows =
      c && g
        ? await db
            .select({
              ...cols,
              countedQuantity: stockCountProductsTable.countedQuantity,
              added: stockCountProductsTable.added,
            })
            .from(stockCountProductsTable)
            .innerJoin(p, eq(p.id, stockCountProductsTable.productId))
            .leftJoin(categoriesTable, eq(categoriesTable.id, p.categoryId))
            .leftJoin(subCategoriesTable, eq(subCategoriesTable.id, p.subCategoryId))
            .where(and(eq(stockCountProductsTable.stockCountId, c.id), eq(stockCountProductsTable.godownId, input.godownId)))
            .orderBy(...order)
        : await db
            .select({ ...cols, countedQuantity: sql<number | null>`null`, added: sql<boolean>`false` })
            .from(productGodownsTable)
            .innerJoin(p, eq(p.id, productGodownsTable.productId))
            .leftJoin(categoriesTable, eq(categoriesTable.id, p.categoryId))
            .leftJoin(subCategoriesTable, eq(subCategoriesTable.id, p.subCategoryId))
            .where(and(eq(productGodownsTable.godownId, input.godownId), gt(productGodownsTable.quantity, 0), isNull(p.deletedAt)))
            .orderBy(...order);
    // begun: what was brought in since shows too, empty (listed by the next count typed or at Submit)
    if (c && g?.status === "counting") {
      const listed = new Set(rows.map((r) => r.productId));
      const arrived = await db
        .select({ ...cols, countedQuantity: sql<number | null>`null`, added: sql<boolean>`false` })
        .from(productGodownsTable)
        .innerJoin(p, eq(p.id, productGodownsTable.productId))
        .leftJoin(categoriesTable, eq(categoriesTable.id, p.categoryId))
        .leftJoin(subCategoriesTable, eq(subCategoriesTable.id, p.subCategoryId))
        .where(and(eq(productGodownsTable.godownId, input.godownId), gt(productGodownsTable.quantity, 0), isNull(p.deletedAt)))
        .orderBy(...order);
      rows.push(...arrived.filter((a) => !listed.has(a.productId)));
    }
    return {
      godownId: input.godownId,
      godownName: g?.godownName ?? godown.name,
      status: g?.status ?? "not_started",
      lockedUntil: g?.status === "counting" ? lockEnd(g.updatedAt) : null,
      lines: rows.map((r) => ({
        ...r,
        packSize: r.packSize === null ? null : Number(r.packSize),
        packCount: r.packCount === null ? null : Number(r.packCount),
        packSizeCode: r.packSizeCode as CountingLineModel["packSizeCode"],
      })),
    };
  }

  // what was counted of one pack size, saved as typed (empty again: not counted); the first count begins the godown
  async setCount(input: SetCountInputModel, actor: ActorModel): Promise<void> {
    await db.transaction(async (tx) => {
      await this.begin(tx, input.godownId, actor);
      const { count: c, godown: g } = await this.countingGodown(tx, input.godownId);
      await this.touch(tx, g.id);
      await this.listHeld(tx, c.id, g.godownId, g.godownName);
      const [l] = await tx
        .update(stockCountProductsTable)
        .set({ countedQuantity: input.quantity, countedById: actor.id })
        .where(
          and(
            eq(stockCountProductsTable.stockCountId, c.id),
            eq(stockCountProductsTable.godownId, input.godownId),
            eq(stockCountProductsTable.productId, input.productId),
          ),
        )
        .returning({ id: stockCountProductsTable.id });
      if (!l) throw new TRPCError({ code: "NOT_FOUND", message: "This pack size isn't on the godown's list." });
    });
  }

  // pack sizes found in the godown that the app doesn't list there, each with what was counted; the app's quantity
  // there is noted (0 if it holds none)
  async addProduct(input: AddCountProductInputModel, actor: ActorModel): Promise<void> {
    await db.transaction(async (tx) => {
      await this.begin(tx, input.godownId, actor);
      const { count: c, godown: g } = await this.countingGodown(tx, input.godownId);
      await this.touch(tx, g.id);
      const ids = input.items.map((i) => i.productId);
      const found = await tx
        .select({ id: productsTable.id })
        .from(productsTable)
        .where(and(inArray(productsTable.id, ids), isNull(productsTable.deletedAt)));
      if (found.length !== ids.length) throw new TRPCError({ code: "NOT_FOUND", message: "Product not found." });
      const listed = await tx
        .select({ id: stockCountProductsTable.id })
        .from(stockCountProductsTable)
        .where(
          and(
            eq(stockCountProductsTable.stockCountId, c.id),
            eq(stockCountProductsTable.godownId, g.godownId),
            inArray(stockCountProductsTable.productId, ids),
          ),
        );
      if (listed.length) throw new TRPCError({ code: "CONFLICT", message: "A pack size is in the list already." });
      const held = await tx
        .select({ productId: productGodownsTable.productId, quantity: productGodownsTable.quantity })
        .from(productGodownsTable)
        .where(and(eq(productGodownsTable.godownId, g.godownId), inArray(productGodownsTable.productId, ids)));
      const heldOf = new Map(held.map((h) => [h.productId, h.quantity]));
      await tx.insert(stockCountProductsTable).values(
        input.items.map((i) => ({
          stockCountId: c.id,
          godownId: g.godownId,
          godownName: g.godownName,
          productId: i.productId,
          systemQuantity: heldOf.get(i.productId) ?? 0,
          countedQuantity: i.quantity,
          countedById: actor.id,
          added: true,
        })),
      );
    });
  }

  // a pack size added by + Product while counting, taken off the list again before Submit (one the app listed stays)
  async removeProduct(input: RemoveCountProductInputModel): Promise<void> {
    await db.transaction(async (tx) => {
      const { count: c, godown: g } = await this.countingGodown(tx, input.godownId);
      await this.touch(tx, g.id);
      const gone = await tx
        .delete(stockCountProductsTable)
        .where(
          and(
            eq(stockCountProductsTable.stockCountId, c.id),
            eq(stockCountProductsTable.godownId, input.godownId),
            eq(stockCountProductsTable.productId, input.productId),
            eq(stockCountProductsTable.added, true),
          ),
        )
        .returning({ id: stockCountProductsTable.id });
      if (!gone.length) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Only a pack size added while counting can be removed." });
    });
  }

  // submit a godown once every pack size in it is counted (compared with the app's quantity now); once every active
  // godown is submitted the day's count is done (on the calendar, mismatches to resolve)
  async submitGodown(input: CountGodownInputModel, actor: ActorModel): Promise<{ done: boolean }> {
    return db.transaction(async (tx) => {
      // (a godown that holds nothing is submitted without a count typed: begun here)
      await this.begin(tx, input.godownId, actor);
      const c = await this.todayRow(tx, true);
      const { godown: g } = await this.countingGodown(tx, input.godownId);
      if (!c) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Today's count isn't going on." });
      // anything brought in since its last count is listed too, and must be counted first
      await this.listHeld(tx, c.id, g.godownId, g.godownName);
      const [empty] = await tx
        .select({ n: count() })
        .from(stockCountProductsTable)
        .where(
          and(
            eq(stockCountProductsTable.stockCountId, c.id),
            eq(stockCountProductsTable.godownId, g.godownId),
            isNull(stockCountProductsTable.countedQuantity),
          ),
        );
      const n = Number(empty?.n ?? 0);
      if (n > 0) throw new TRPCError({ code: "PRECONDITION_FAILED", message: `${n} not counted yet.` });
      // the app's quantity of each pack size now, in this godown (0 where it holds none): what the count is compared
      // with, since sales, purchases and moves carried on while it was counted
      await tx
        .update(stockCountProductsTable)
        .set({
          systemQuantity: sql`coalesce((select ${productGodownsTable.quantity} from ${productGodownsTable} where ${productGodownsTable.godownId} = ${g.godownId} and ${productGodownsTable.productId} = ${stockCountProductsTable.productId}), 0)`,
        })
        .where(and(eq(stockCountProductsTable.stockCountId, c.id), eq(stockCountProductsTable.godownId, g.godownId)));
      await tx.update(stockCountGodownsTable).set({ status: "submitted", submittedAt: new Date() }).where(eq(stockCountGodownsTable.id, g.id));

      // every active godown submitted: the day's count is done
      const [left] = await tx
        .select({ n: count() })
        .from(godownsTable)
        .where(
          and(
            eq(godownsTable.isActive, true),
            sql`not exists (select 1 from ${stockCountGodownsTable} where ${stockCountGodownsTable.godownId} = ${godownsTable.id} and ${stockCountGodownsTable.stockCountId} = ${c.id} and ${stockCountGodownsTable.status} = 'submitted')`,
          ),
        );
      const done = Number(left?.n ?? 0) === 0;
      if (done) await tx.update(stockCountsTable).set({ status: "completed" }).where(eq(stockCountsTable.id, c.id));
      return { done };
    });
  }

  // a paused godown's counts kept (Keep counts): it locks again for another hour and counting carries on
  async resumeGodown(input: CountGodownInputModel): Promise<void> {
    await db.transaction(async (tx) => {
      const { godown: g } = await this.countingGodown(tx, input.godownId, "allow");
      await this.touch(tx, g.id);
    });
  }

  // stop counting one godown (its page's Reset count, or Reset when it paused): what was counted there is wiped and it
  // unlocks; the rest of the day carries on
  async cancelGodown(input: CountGodownInputModel): Promise<void> {
    await db.transaction(async (tx) => {
      const { count: c, godown: g } = await this.countingGodown(tx, input.godownId, "allow");
      await tx
        .delete(stockCountProductsTable)
        .where(and(eq(stockCountProductsTable.stockCountId, c.id), eq(stockCountProductsTable.godownId, g.godownId)));
      await tx.delete(stockCountGodownsTable).where(eq(stockCountGodownsTable.id, g.id));
    });
  }

  // cancel today's count (only by its Cancel button, offered until a godown is submitted): what was counted is wiped;
  // the day can be counted again from zero
  async cancel(): Promise<void> {
    await db.transaction(async (tx) => {
      const c = await this.todayRow(tx, true);
      if (!c || c.status !== "in_progress") throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Today's count isn't going on." });
      // once a godown is submitted (compared, maybe resolved), the day can only be finished or closed the next day
      const [submitted] = await tx
        .select({ id: stockCountGodownsTable.id })
        .from(stockCountGodownsTable)
        .where(and(eq(stockCountGodownsTable.stockCountId, c.id), eq(stockCountGodownsTable.status, "submitted")))
        .limit(1);
      if (submitted) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "A godown is submitted already: today's count can't be cancelled." });
      await tx.delete(stockCountProductsTable).where(eq(stockCountProductsTable.stockCountId, c.id));
      await tx.delete(stockCountGodownsTable).where(eq(stockCountGodownsTable.stockCountId, c.id));
      await tx.update(stockCountsTable).set({ status: "cancelled" }).where(eq(stockCountsTable.id, c.id));
    });
  }
}
