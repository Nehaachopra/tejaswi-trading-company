import { TRPCError } from "@trpc/server";
import { and, asc, count, db, desc, eq, gte, inArray, lte, sql } from "@repo/database";
import {
  categoriesTable,
  partiesTable,
  partyAddressesTable,
  productPricesTable,
  productsTable,
  purchaseOrderProductsTable,
  purchaseOrdersTable,
  purchaseProductsTable,
  purchasesTable,
  subCategoriesTable,
  transactionsTable,
  deletedProductsTable,
} from "@repo/database/schema";
import { anyProduct } from "../product/any-product";

import type { ActorModel } from "../accounts/model";
import { fromPaise, toPaise } from "../accounts/money";
import PartyService from "../party";
import ProductService from "../product";
import OrderEditService from "../order-edit";
import { undoEdits } from "../order-edit/original";
import SettingService from "../setting";
import type { Tx } from "../stock/engine";
import AssignedIdCounter from "../transaction/assigned-id";
import { syncPurchaseOrderReceived } from "./received";
import {
  type CreatePurchaseOrderInputModel,
  createPurchaseOrderInputModel,
  type ListPurchaseOrdersInputModel,
  openLineKey,
  type PurchaseOrderLineInputModel,
  type PurchaseOrderIdInputModel,
  type PurchaseOrderModel,
  type PurchaseOrderSummaryModel,
  type SharedPurchaseOrderModel,
  type SupplierPhoneInputModel,
  type UpdatePurchaseOrderInputModel,
  updatePurchaseOrderInputModel,
} from "./model";


// the day it is in India, as YYYY-MM-DD
const indiaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

// the figures of each item, all in paise: its value after its own discount, GST on that value, and its share of the
// whole-order discount (spread by value, the last item taking what rounding leaves). The order discount comes off the
// total after GST, so GST is on each item's full value; it can't be more than the items' value before GST
export function priceLines(lines: { quantity: number; rate: number; discount: number; gstRate: number }[], orderDiscount: number) {
  const values = lines.map((l) => l.quantity * toPaise(l.rate) - toPaise(l.discount));
  const subtotal = values.reduce((a, b) => a + b, 0);
  const off = toPaise(orderDiscount);
  if (off > subtotal) throw new TRPCError({ code: "BAD_REQUEST", message: "The order discount can't be more than the items' value." });
  let left = off;
  const priced = values.map((value, i) => {
    const share = i === values.length - 1 ? left : subtotal === 0 ? 0 : Math.round((off * value) / subtotal);
    left -= share;
    const gst = Math.round((value * lines[i]!.gstRate) / 100);
    return { value, share, gst };
  });
  const gst = priced.reduce((a, p) => a + p.gst, 0);
  return { priced, subtotal, off, gst, total: subtotal - off + gst };
}

const UNIT = { KGS: "kg", LTR: "ltr", BOX: "box", PCS: "pcs" } as const;

// Purchase orders (admin only): what we've asked a supplier for. No money or stock moves here; each delivery is a
// purchase linked to the order, and what has arrived is added up from those purchases. Editable and cancellable while
// pending; done once every item has fully arrived
export default class PurchaseOrderService {
  constructor(
    private readonly ids = new AssignedIdCounter(),
    private readonly settings = new SettingService(),
    private readonly parties = new PartyService(),
    private readonly edits = new OrderEditService(),
    private readonly products = new ProductService(),
  ) {}

  // a save that hit a pack size already there (a product added on a row): said in words
  private async wordConflict<T>(save: () => Promise<T>): Promise<T> {
    try {
      return await save();
    } catch (error) {
      const code = ((error as { cause?: { code?: string } })?.cause ?? (error as { code?: string }))?.code;
      if (code === "23505") throw new TRPCError({ code: "CONFLICT", message: "One of the new pack sizes already exists." });
      throw error;
    }
  }

  // the rows with a product added on them (a new category, sub-category, brand or pack size): each made now, inside the
  // order's save, with no selling price; a new category or sub-category two rows name is made once. Gives back the rows
  // with each such product's id
  private async madeProducts(tx: Tx, lines: PurchaseOrderLineInputModel[], actor: ActorModel) {
    const madeCategories = new Map<string, string>();
    const madeSubs = new Map<string, string>();
    const out: PurchaseOrderLineInputModel[] = [];
    for (const l of lines) {
      if (!l.newProduct) {
        out.push(l);
        continue;
      }
      const asked = l.newProduct;
      let { categoryId, newCategoryName, subCategoryId, newSubCategoryName } = asked;
      // (a name an earlier row made: that one)
      const madeCategory = newCategoryName ? madeCategories.get(newCategoryName.toLowerCase()) : undefined;
      if (madeCategory) [categoryId, newCategoryName] = [madeCategory, undefined];
      const madeSub = categoryId && newSubCategoryName ? madeSubs.get(`${categoryId}|${newSubCategoryName.toLowerCase()}`) : undefined;
      if (madeSub) [subCategoryId, newSubCategoryName] = [madeSub, undefined];
      const [id] = await this.products.createIn(
        tx,
        { fromPurchase: true, categoryId, newCategoryName, subCategoryId, newSubCategoryName, brand: asked.brand, name: asked.name, packs: asked.packs },
        actor,
      );
      const [made] = await tx.select({ categoryId: productsTable.categoryId, subCategoryId: productsTable.subCategoryId }).from(productsTable).where(eq(productsTable.id, id!));
      if (asked.newCategoryName) madeCategories.set(asked.newCategoryName.toLowerCase(), made!.categoryId);
      if (asked.newSubCategoryName) madeSubs.set(`${made!.categoryId}|${asked.newSubCategoryName.toLowerCase()}`, made!.subCategoryId);
      out.push({ ...l, productId: id!, newProduct: null });
    }
    return out;
  }

  // the supplier: an active party marked as a supplier
  private async supplierIn(tx: Tx, partyId: string) {
    const [party] = await tx.select().from(partiesTable).where(eq(partiesTable.id, partyId));
    if (!party) throw new TRPCError({ code: "NOT_FOUND", message: "Supplier not found." });
    if (!party.isActive) throw new TRPCError({ code: "PRECONDITION_FAILED", message: `${party.name} is inactive.` });
    // any party may be ordered from (the phone is anyone's); an order never changes what they are to us (a purchase
    // from them, when it comes, does)
    return party;
  }

  // each row's GST %, as a sale order's: a named product's (active, not deleted, with a GST % set); an open row's (no
  // brand) from the sub-category's active pack sizes of that size with a GST %, which must all share one (the brand is
  // picked when it arrives). Also each open row's sub-category name, kept on the line
  private async ratesFor(tx: Tx, lines: PurchaseOrderLineInputModel[]) {
    const named = lines.filter((l) => l.productId !== null).map((l) => ({ productId: l.productId! }));
    const namedRates = named.length ? await this.gstRatesIn(tx, named) : [];
    const out: { rate: number; subCategoryName: string | null }[] = [];
    let n = 0;
    for (const l of lines) {
      if (l.productId !== null) {
        out.push({ rate: namedRates[n++]!, subCategoryName: null });
        continue;
      }
      const o = l.open!;
      const [sub] = await tx.select({ name: subCategoriesTable.name }).from(subCategoriesTable).where(eq(subCategoriesTable.id, o.subCategoryId));
      if (!sub) throw new TRPCError({ code: "NOT_FOUND", message: "Sub-category not found." });
      const packs = await tx
        .select({ gst: productPricesTable.gstPercent })
        .from(productsTable)
        .innerJoin(productPricesTable, eq(productPricesTable.productId, productsTable.id))
        .where(
          and(
            eq(productsTable.subCategoryId, o.subCategoryId),
            eq(productsTable.packSize, o.packSize),
            eq(productsTable.packSizeCode, o.packSizeCode),
            eq(productsTable.packCount, o.packCount),
            eq(productsTable.isActive, true),
            sql`${productsTable.deletedAt} IS NULL`,
            sql`${productPricesTable.gstPercent} IS NOT NULL`,
          ),
        );
      if (packs.length === 0) throw new TRPCError({ code: "NOT_FOUND", message: "No brand has that pack size." });
      const gsts = new Set(packs.map((p) => Number(p.gst)));
      if (gsts.size > 1) throw new TRPCError({ code: "PRECONDITION_FAILED", message: `Brands of ${sub.name} differ in GST %. Pick the brand.` });
      out.push({ rate: [...gsts][0]!, subCategoryName: sub.name });
    }
    return out;
  }

  // each item's GST %, from its product: active, not deleted, with a GST % set
  private async gstRatesIn(tx: Tx, lines: { productId: string }[]) {
    const ids = lines.map((l) => l.productId);
    const rows = await tx
      .select({ id: productsTable.id, isActive: productsTable.isActive, deletedAt: productsTable.deletedAt, gst: productPricesTable.gstPercent })
      .from(productsTable)
      .leftJoin(productPricesTable, eq(productPricesTable.productId, productsTable.id))
      .where(inArray(productsTable.id, ids));
    const byId = new Map(rows.map((r) => [r.id, r]));
    return lines.map((l) => {
      const row = byId.get(l.productId);
      if (!row || row.deletedAt) throw new TRPCError({ code: "NOT_FOUND", message: "Product not found." });
      if (!row.isActive) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "An item is inactive." });
      if (row.gst == null) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Set the GST % for every item first." });
      return Number(row.gst);
    });
  }

  // a pending order, locked for this save
  private async pendingIn(tx: Tx, id: string) {
    const [order] = await tx.select().from(purchaseOrdersTable).where(eq(purchaseOrdersTable.id, id)).for("update");
    if (!order) throw new TRPCError({ code: "NOT_FOUND", message: "Order not found." });
    if (order.status !== "pending") throw new TRPCError({ code: "PRECONDITION_FAILED", message: `This order is ${order.status}.` });
    return order;
  }

  // delivery expected on the order's date or later
  private checkExpected(expected: string | null, orderDate: string) {
    if (expected && expected < orderDate) throw new TRPCError({ code: "BAD_REQUEST", message: "Delivery can't be before the order date." });
  }

  // a new order, as a sale order is made: a supplier picked (or kept by name and phone), its rows (named or open, a
  // price optional), no discount; nothing is held, nothing moves until goods arrive
  async create(rawInput: CreatePurchaseOrderInputModel, actor: ActorModel): Promise<PurchaseOrderModel> {
    const input = createPurchaseOrderInputModel.parse(rawInput);
    // dated the day it's made (India), never typed
    const orderDate = indiaToday();
    this.checkExpected(input.expectedDeliveryDate, orderDate);
    const id = await this.wordConflict(() => db.transaction(async (tx) => {
      if (input.partyId) await this.supplierIn(tx, input.partyId);
      // products added on the rows: made in this save
      const lines = await this.madeProducts(tx, input.lines, actor);
      const rows = await this.ratesFor(tx, lines);
      const p = priceLines(
        // a row with no price counts as nothing in the totals
        lines.map((l, i) => ({ quantity: l.quantity, rate: l.rateBeforeGst ?? 0, discount: 0, gstRate: rows[i]!.rate })),
        // no discount on a purchase order
        0,
      );
      const [order] = await tx
        .insert(purchaseOrdersTable)
        .values({
          orderId: await this.ids.next(tx, "PO", new Date(`${orderDate}T12:00:00+05:30`)),
          partyId: input.partyId,
          supplierName: input.supplier?.name ?? null,
          supplierPhone: input.supplier?.phone ?? null,
          orderedById: actor.id,
          orderedByName: actor.name.slice(0, 255),
          orderDate,
          expectedDeliveryDate: input.expectedDeliveryDate,
          remarks: input.remarks || null,
          subtotal: fromPaise(p.subtotal),
          discountAmount: "0.00",
          gstAmount: fromPaise(p.gst),
          // rounded to the rupee, as a purchase's (the round off is the difference, worked out where it's shown)
          totalAmount: fromPaise(Math.round(p.total / 100) * 100),
        })
        .returning({ id: purchaseOrdersTable.id });
      await tx.insert(purchaseOrderProductsTable).values(
        lines.map((l, i) => ({
          purchaseOrderId: order!.id,
          productId: l.productId,
          // an open row: its sub-category and pack size
          subCategoryId: l.open?.subCategoryId ?? null,
          subCategoryName: rows[i]!.subCategoryName,
          packSize: l.open?.packSize ?? null,
          packSizeCode: l.open?.packSizeCode ?? null,
          packCount: l.open?.packCount ?? null,
          quantityOrdered: l.quantity,
          rateBeforeGst: l.rateBeforeGst == null ? null : fromPaise(toPaise(l.rateBeforeGst)),
          gstRate: String(rows[i]!.rate),
          gstAmount: fromPaise(p.priced[i]!.gst),
        })),
      );
      return order!.id;
    }));
    return this.get({ id });
  }

  // the price one pack of each product last came in at, with GST and after its discount (from its newest purchase that
  // still stands): the basis a purchase order's row shows as Current
  async lastPrices(): Promise<{ productId: string; priceAfterGst: number }[]> {
    type Row = { product_id: string; paid: string; quantity: number };
    const result = await db.execute(sql`
      select distinct on (pp.product_id) pp.product_id,
        (pp.gross_product_price - pp.discount_amount + pp.gst_amount) as paid, pp.quantity
      from ${purchaseProductsTable} pp
      join ${purchasesTable} p on p.id = pp.purchase_id
      join ${transactionsTable} t on t.id = p.transaction_id and t.status = 'active'
      where pp.quantity > 0
      order by pp.product_id, t.date_time desc, pp.created_at desc`);
    const rows = ((result as unknown as { rows?: Row[] }).rows ?? (result as unknown as Row[])) as Row[];
    return rows.map((r) => ({ productId: r.product_id, priceAfterGst: Math.round((Number(r.paid) * 100) / Number(r.quantity)) / 100 }));
  }

  // a pending order changed, as a sale order is: its rows. A row kept (by its id) takes its new price and how many are
  // still to come (on top of what has arrived); its picks stay. A row left out stops: it keeps only what has arrived,
  // and goes when nothing has. New rows are checked as when the order was made (a product added on a row made in this
  // save). The supplier, expected day and remarks stay; each change is kept for its History
  async update(rawInput: UpdatePurchaseOrderInputModel, actor: ActorModel): Promise<PurchaseOrderModel> {
    const input = updatePurchaseOrderInputModel.parse(rawInput);
    await this.wordConflict(() => db.transaction(async (tx) => {
      const order = await this.pendingIn(tx, input.id);

      // its rows as they are, and how many have arrived on each
      const old = await tx.select().from(purchaseOrderProductsTable).where(eq(purchaseOrderProductsTable.purchaseOrderId, order.id));
      const came = new Map(old.map((l) => [l.id, l.receivedQuantity]));
      const byId = new Map(old.map((l) => [l.id, l]));
      for (const l of input.lines) {
        if (l.lineId && !byId.has(l.lineId)) throw new TRPCError({ code: "NOT_FOUND", message: "A row of this order was not found." });
      }

      // the new rows (a product added on one made now), each with its GST % and an open row's sub-category name
      const added = await this.madeProducts(tx, input.lines.filter((l) => l.lineId === null), actor);
      const kept = new Map(input.lines.filter((l) => l.lineId !== null).map((l) => [l.lineId!, l]));

      // each pack size once: the rows that stay (kept, or stopped with something arrived) and the new ones
      const stays = old.filter((l) => kept.has(l.id) || (came.get(l.id) ?? 0) > 0);
      const keys = [
        ...stays.map((l) => l.productId ?? `open:${l.subCategoryId}|${l.packSize}|${l.packSizeCode}|${l.packCount}`),
        ...added.map((l) => l.productId ?? `open:${openLineKey(l.open!)}`),
      ];
      if (new Set(keys).size !== keys.length) throw new TRPCError({ code: "BAD_REQUEST", message: "Each pack size once." });
      if (keys.length === 0) throw new TRPCError({ code: "BAD_REQUEST", message: "Add an item." });
      const rows = await this.ratesFor(tx, added);

      // the rows after the change: each with how many are ordered (arrived + still to come), its rate and GST %
      const after = [
        ...stays.map((l) => {
          const edit = kept.get(l.id);
          const waits = edit ? edit.quantity : 0;
          return {
            old: l,
            add: null,
            subCategoryName: l.subCategoryName,
            quantity: (came.get(l.id) ?? 0) + waits,
            rate: edit ? edit.rateBeforeGst : l.rateBeforeGst === null ? null : Number(l.rateBeforeGst),
            gstRate: Number(l.gstRate),
            waits,
          };
        }),
        ...added.map((l, i) => ({
          old: null,
          add: l,
          subCategoryName: rows[i]!.subCategoryName,
          quantity: l.quantity,
          rate: l.rateBeforeGst,
          gstRate: rows[i]!.rate,
          waits: l.quantity,
        })),
      ];
      const p = priceLines(
        // a row with no price counts as nothing in the totals
        after.map((a) => ({ quantity: a.quantity, rate: a.rate ?? 0, discount: 0, gstRate: a.gstRate })),
        0,
      );

      // the rows saved: kept ones changed in place, stopped ones with nothing arrived deleted, new ones added
      const gone = old.filter((l) => !stays.includes(l));
      if (gone.length) await tx.delete(purchaseOrderProductsTable).where(inArray(purchaseOrderProductsTable.id, gone.map((l) => l.id)));
      for (const [i, a] of after.entries()) {
        const figures = {
          quantityOrdered: a.quantity,
          rateBeforeGst: a.rate === null ? null : fromPaise(toPaise(a.rate)),
          discountAmount: "0.00",
          gstAmount: fromPaise(p.priced[i]!.gst),
        };
        if (a.old) await tx.update(purchaseOrderProductsTable).set(figures).where(eq(purchaseOrderProductsTable.id, a.old.id));
        else
          await tx.insert(purchaseOrderProductsTable).values({
            purchaseOrderId: order.id,
            productId: a.add!.productId,
            subCategoryId: a.add!.open?.subCategoryId ?? null,
            subCategoryName: a.subCategoryName,
            packSize: a.add!.open?.packSize ?? null,
            packSizeCode: a.add!.open?.packSizeCode ?? null,
            packCount: a.add!.open?.packCount ?? null,
            gstRate: String(a.gstRate),
            ...figures,
          });
      }
      // (a new row may already count what earlier purchases brought)
      if (added.length) await syncPurchaseOrderReceived(tx, order.id);
      await tx
        .update(purchaseOrdersTable)
        .set({
          subtotal: fromPaise(p.subtotal),
          discountAmount: "0.00",
          gstAmount: fromPaise(p.gst),
          // rounded to the rupee, as a purchase's
          totalAmount: fromPaise(Math.round(p.total / 100) * 100),
          // nothing left to come (each row cut to what has arrived): done
          status: after.every((a) => a.waits === 0) ? "completed" : "pending",
        })
        .where(eq(purchaseOrdersTable.id, order.id));

      // what changed, kept for its History: each row by its product, or (any brand) its name
      const openName = (subCategoryName: string | null, size: number | null, code: string | null, count: number | null) =>
        `${subCategoryName ?? ""} ${size ?? ""} ${UNIT[(code ?? "KGS") as keyof typeof UNIT]}${(count ?? 1) > 1 ? ` × ${count}` : ""}`.trim();
      type Snap = { productId: string | null; subCategoryName: string | null; packSize: number | null; packSizeCode: string | null; packCount: number | null; quantity: number; rate: number | null };
      const snapshot = (lines: Snap[]) =>
        lines.map((l) => ({
          productId: l.productId,
          itemName: l.productId ? null : openName(l.subCategoryName, l.packSize, l.packSizeCode, l.packCount),
          quantity: l.quantity,
          rate: l.rate,
        }));
      const same = { party: "", expected: order.expectedDeliveryDate, remarks: order.remarks };
      await this.edits.record(
        tx,
        { kind: "purchase", id: order.id },
        actor,
        {
          ...same,
          discount: 0,
          lines: snapshot(old.map((l) => ({ ...l, quantity: l.quantityOrdered, rate: l.rateBeforeGst === null ? null : Number(l.rateBeforeGst) }))),
        },
        {
          ...same,
          // (no discount on an order: not logged)
          discount: 0,
          lines: snapshot(
            after.map((a) =>
              a.old
                ? { ...a.old, quantity: a.quantity, rate: a.rate }
                : { productId: a.add!.productId, subCategoryName: a.subCategoryName, packSize: a.add!.open?.packSize ?? null, packSizeCode: a.add!.open?.packSizeCode ?? null, packCount: a.add!.open?.packCount ?? null, quantity: a.quantity, rate: a.rate },
            ),
          ),
        },
      );
    }));
    return this.get({ id: input.id });
  }

  // a pending order called off; what already arrived stays bought
  async cancel(input: PurchaseOrderIdInputModel, actor: ActorModel): Promise<PurchaseOrderModel> {
    await db.transaction(async (tx) => {
      await this.pendingIn(tx, input.id);
      await tx
        .update(purchaseOrdersTable)
        .set({ status: "cancelled", cancelledById: actor.id, cancelledByName: actor.name.slice(0, 255) })
        .where(eq(purchaseOrdersTable.id, input.id));
    });
    return this.get({ id: input.id });
  }

  // the orders, newest first (by status, supplier and days ordered): number, status, who it's from and how many
  // products (and how many still to come)
  async list(input: ListPurchaseOrdersInputModel): Promise<PurchaseOrderSummaryModel[]> {
    const items = db
      .select({
        purchaseOrderId: purchaseOrderProductsTable.purchaseOrderId,
        n: count().as("n"),
        // its items with no price: then it has no total
        unpriced: sql<number>`count(*) filter (where ${purchaseOrderProductsTable.rateBeforeGst} is null)`.mapWith(Number).as("unpriced"),
        // its products with something still to come
        left: sql<number>`count(*) filter (where ${purchaseOrderProductsTable.receivedQuantity} < ${purchaseOrderProductsTable.quantityOrdered})`.mapWith(Number).as("left"),
        quantity: sql<number>`sum(${purchaseOrderProductsTable.quantityOrdered})`.mapWith(Number).as("quantity"),
        received: sql<number>`sum(least(${purchaseOrderProductsTable.receivedQuantity}, ${purchaseOrderProductsTable.quantityOrdered}))`.mapWith(Number).as("received"),
      })
      .from(purchaseOrderProductsTable)
      .groupBy(purchaseOrderProductsTable.purchaseOrderId)
      .as("items");
    const rows = await db
      .select({ o: purchaseOrdersTable, partyName: partiesTable.name, partyPhone: partiesTable.phone, city: partyAddressesTable.city, n: items.n, unpriced: items.unpriced, left: items.left, quantity: items.quantity, received: items.received })
      .from(purchaseOrdersTable)
      .leftJoin(partiesTable, eq(partiesTable.id, purchaseOrdersTable.partyId))
      // the supplier's default address, for its town
      .leftJoin(
        partyAddressesTable,
        and(eq(partyAddressesTable.partyId, purchaseOrdersTable.partyId), eq(partyAddressesTable.isActive, true), eq(partyAddressesTable.isDefault, true)),
      )
      .leftJoin(items, eq(items.purchaseOrderId, purchaseOrdersTable.id))
      .where(
        and(
          input.status ? eq(purchaseOrdersTable.status, input.status) : undefined,
          input.partyId ? eq(purchaseOrdersTable.partyId, input.partyId) : undefined,
          input.from ? gte(purchaseOrdersTable.orderDate, input.from) : undefined,
          input.to ? lte(purchaseOrdersTable.orderDate, input.to) : undefined,
        ),
      )
      .orderBy(desc(purchaseOrdersTable.orderDate), desc(purchaseOrdersTable.orderId));
    return rows.map(({ o, partyName, partyPhone, city, n, unpriced, left, quantity, received }) => ({
      id: o.id,
      orderId: o.orderId,
      orderDate: o.orderDate,
      expectedDeliveryDate: o.expectedDeliveryDate,
      status: o.status,
      party: { id: o.partyId, name: o.partyId ? (partyName ?? "") : (o.supplierName ?? "") },
      phone: o.partyId ? (partyPhone ?? null) : o.supplierPhone,
      city: o.partyId ? (city ?? null) : null,
      itemCount: Number(n ?? 0),
      // (only while it's pending)
      remainingCount: o.status === "pending" ? Number(left ?? 0) : 0,
      totalAmount: Number(unpriced ?? 0) > 0 ? null : Number(o.totalAmount),
      quantity: Number(quantity ?? 0),
      received: Number(received ?? 0),
    }));
  }

  // the supplier's WhatsApp number, typed when the order is shared: kept on the supplier if they have no phone yet (or
  // on the order, for someone kept by name)
  async saveSupplierPhone(input: SupplierPhoneInputModel) {
    await db.transaction(async (tx) => {
      const [order] = await tx.select({ partyId: purchaseOrdersTable.partyId, phone: purchaseOrdersTable.supplierPhone }).from(purchaseOrdersTable).where(eq(purchaseOrdersTable.id, input.id));
      if (!order) throw new TRPCError({ code: "NOT_FOUND", message: "Order not found." });
      if (order.partyId) await this.parties.addPhoneIn(tx, order.partyId, input.phone);
      else if (!order.phone) await tx.update(purchaseOrdersTable).set({ supplierPhone: input.phone }).where(eq(purchaseOrdersTable.id, input.id));
    });
  }

  // the order as a document: the order, our details on top, and the supplier's phone and default address (someone kept
  // by name: their phone, no address)
  async document(input: PurchaseOrderIdInputModel): Promise<SharedPurchaseOrderModel> {
    const order = await this.get(input);
    const [kept] = await db.select({ phone: purchaseOrdersTable.supplierPhone }).from(purchaseOrdersTable).where(eq(purchaseOrdersTable.id, input.id));
    const partyId = order.party.id;
    const [party] = partyId ? await db.select({ shortName: partiesTable.shortName, phone: partiesTable.phone }).from(partiesTable).where(eq(partiesTable.id, partyId)) : [];
    const [a] = partyId
      ? await db
          .select()
          .from(partyAddressesTable)
          .where(and(eq(partyAddressesTable.partyId, partyId), eq(partyAddressesTable.isActive, true), eq(partyAddressesTable.isDefault, true)))
      : [];
    return {
      order,
      company: await this.settings.get("company"),
      supplier: {
        shortName: party?.shortName ?? null,
        phone: partyId ? (party?.phone ?? null) : (kept?.phone ?? null),
        address: a
          ? { line1: a.addressLine1, line2: a.addressLine2, landmark: a.landmark, city: a.city, district: a.district, state: a.state, stateCode: a.stateCode, postalCode: a.postalCode, gstin: a.gstin }
          : null,
      },
    };
  }

  // the order as first placed, as a document: today's order with its edits undone (see undoEdits)
  async original(input: PurchaseOrderIdInputModel): Promise<SharedPurchaseOrderModel> {
    const doc = await this.document(input);
    const o = doc.order;
    // a line put back: bare figures (the document shows only its names and quantity)
    const first = await undoEdits(o, { received: 0, discount: 0, orderDiscountShare: 0, gstRate: 0, gstAmount: 0, total: null });
    return { ...doc, order: { ...o, ...first, itemCount: first.lines.length, totalAmount: null } };
  }

  // one order in full: its items (named or open) with what has arrived, the GST split by the supplier's state, and its
  // deliveries
  async get(input: PurchaseOrderIdInputModel): Promise<PurchaseOrderModel> {
    const [row] = await db
      .select({ o: purchaseOrdersTable, partyName: partiesTable.name, partyPhone: partiesTable.phone })
      .from(purchaseOrdersTable)
      .leftJoin(partiesTable, eq(partiesTable.id, purchaseOrdersTable.partyId))
      .where(eq(purchaseOrdersTable.id, input.id));
    if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Order not found." });
    const { o, partyName, partyPhone } = row;

    const [lines, deliveries, [address], company] = await Promise.all([
      db
        // each line's pack size, listed or deleted, and its category's and sub-category's names (an open line's: its
        // own sub-category, and that one's category)
        .select({
          l: purchaseOrderProductsTable,
          brand: anyProduct.brand,
          name: anyProduct.name,
          packSize: anyProduct.packSize,
          packCount: anyProduct.packCount,
          packSizeCode: anyProduct.packSizeCode,
          category: sql<string | null>`coalesce(${anyProduct.categoryName}, (
            select c.name from ${subCategoriesTable} s join ${categoriesTable} c on c.id = s.category_id
            where s.id = ${purchaseOrderProductsTable.subCategoryId}
          ))`,
          subCategory: sql<string | null>`coalesce(
            (select s.name from ${subCategoriesTable} s where s.id = ${productsTable.subCategoryId}),
            ${deletedProductsTable.subCategoryName},
            ${purchaseOrderProductsTable.subCategoryName}
          )`,
        })
        .from(purchaseOrderProductsTable)
        .leftJoin(productsTable, eq(productsTable.id, purchaseOrderProductsTable.productId))
        .leftJoin(deletedProductsTable, eq(deletedProductsTable.id, purchaseOrderProductsTable.productId))
        .leftJoin(categoriesTable, eq(categoriesTable.id, productsTable.categoryId))
        .where(eq(purchaseOrderProductsTable.purchaseOrderId, o.id))
        .orderBy(asc(purchaseOrderProductsTable.createdAt), asc(purchaseOrderProductsTable.id)),
      db
        .select({ transactionId: transactionsTable.id, assignedId: transactionsTable.assignedId, dateTime: transactionsTable.dateTime, purchaseId: purchasesTable.id, vehicleNumber: purchasesTable.vehicleNumber, byName: transactionsTable.createdByName })
        .from(purchasesTable)
        .innerJoin(transactionsTable, eq(transactionsTable.id, purchasesTable.transactionId))
        .where(and(eq(purchasesTable.orderId, o.id), eq(transactionsTable.status, "active")))
        .orderBy(transactionsTable.dateTime),
      o.partyId
        ? db
            .select({ stateCode: partyAddressesTable.stateCode })
            .from(partyAddressesTable)
            .where(and(eq(partyAddressesTable.partyId, o.partyId), eq(partyAddressesTable.isActive, true), eq(partyAddressesTable.isDefault, true)))
        : Promise.resolve([] as { stateCode: string }[]),
      this.settings.get("company"),
    ]);

    // each delivery's quantity, from its purchase's items
    const deliveryItems = deliveries.length
      ? await db
          .select({ purchaseId: purchaseProductsTable.purchaseId, productId: purchaseProductsTable.productId, quantity: purchaseProductsTable.quantity })
          .from(purchaseProductsTable)
          .where(inArray(purchaseProductsTable.purchaseId, deliveries.map((d) => d.purchaseId)))
      : [];

    // the figures again, for each line's share of the order discount (an unpriced row counts as nothing)
    const p = priceLines(
      lines.map(({ l }) => ({ quantity: l.quantityOrdered, rate: Number(l.rateBeforeGst ?? 0), discount: Number(l.discountAmount), gstRate: Number(l.gstRate) })),
      Number(o.discountAmount),
    );
    const gst = Number(o.gstAmount);
    const sameState = !address || address.stateCode === company.stateCode;
    const cgst = sameState ? Math.floor(toPaise(gst) / 2) / 100 : 0;

    const items = lines.map(({ l, brand, name, packSize, packCount, packSizeCode, category, subCategory }, i) => ({
      id: l.id,
      productId: l.productId,
      subCategoryId: l.productId ? null : l.subCategoryId,
      // its category, shown over the name
      category: category ?? "",
      subCategory: subCategory ?? "",
      // an open line: its sub-category, and its own pack size
      title: l.productId ? [brand, name].filter(Boolean).join(" ") : (l.subCategoryName ?? ""),
      packSize: l.productId ? packSize : l.packSize!,
      packCount: l.productId ? packCount : l.packCount!,
      packSizeCode: l.productId ? packSizeCode : l.packSizeCode!,
      quantity: l.quantityOrdered,
      // how many have come on it, as kept on the row
      received: l.receivedQuantity,
      // none: no price agreed
      rateBeforeGst: l.rateBeforeGst == null ? null : Number(l.rateBeforeGst),
      discount: Number(l.discountAmount),
      orderDiscountShare: p.priced[i]!.share / 100,
      gstRate: Number(l.gstRate),
      gstAmount: Number(l.gstAmount),
      total: l.rateBeforeGst == null ? null : (p.priced[i]!.value - p.priced[i]!.share + p.priced[i]!.gst) / 100,
    }));

    return {
      id: o.id,
      orderId: o.orderId,
      orderDate: o.orderDate,
      expectedDeliveryDate: o.expectedDeliveryDate,
      status: o.status,
      party: { id: o.partyId, name: o.partyId ? (partyName ?? "") : (o.supplierName ?? "") },
      // the supplier's phone (someone kept by name: the one kept on the order)
      phone: o.partyId ? (partyPhone ?? null) : o.supplierPhone,
      itemCount: items.length,
      remainingCount: o.status === "pending" ? items.filter((l) => l.received < l.quantity).length : 0,
      totalAmount: items.some((l) => l.rateBeforeGst === null) ? null : Number(o.totalAmount),
      quantity: items.reduce((a, l) => a + l.quantity, 0),
      received: items.reduce((a, l) => a + Math.min(l.received, l.quantity), 0),
      lines: items,
      subtotal: Number(o.subtotal),
      orderDiscount: Number(o.discountAmount),
      gst: { cgst, sgst: sameState ? Math.round((gst - cgst) * 100) / 100 : 0, igst: sameState ? 0 : gst, total: gst },
      remarks: o.remarks,
      orderedByName: o.orderedByName,
      deliveries: deliveries.map((d) => {
        const mine = deliveryItems.filter((x) => x.purchaseId === d.purchaseId);
        return {
          transactionId: d.transactionId,
          assignedId: d.assignedId,
          dateTime: d.dateTime,
          quantity: mine.reduce((a, x) => a + x.quantity, 0),
          vehicleNumber: d.vehicleNumber,
          byName: d.byName,
          items: mine.map((x) => ({ productId: x.productId, quantity: x.quantity })),
        };
      }),
      edits: await this.edits.listFor(db, { kind: "purchase", id: o.id }),
      createdAt: o.createdAt,
      // a cancel is the order's last change
      cancelledAt: o.status === "cancelled" ? o.updatedAt : null,
      cancelledByName: o.status === "cancelled" ? o.cancelledByName : null,
    };
  }
}
