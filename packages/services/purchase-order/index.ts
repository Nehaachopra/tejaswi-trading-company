import { TRPCError } from "@trpc/server";
import { and, asc, count, db, desc, eq, gte, inArray, isNull, lte, sql } from "@repo/database";
import {
  categoriesTable,
  partiesTable,
  partyAddressesTable,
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
import { assertSeen } from "../order-edit/seen";
import { syncPurchaseOrderReceived } from "./received";
import { gstOf, placeIn } from "./waiting";
import {
  type AddOrderBrandInputModel,
  addOrderBrandInputModel,
  type CreatePurchaseOrderInputModel,
  createPurchaseOrderInputModel,
  type ListPurchaseOrdersInputModel,
  type PurchaseOrderLineInputModel,
  type PurchaseOrderIdInputModel,
  type PurchaseOrderModel,
  type PurchaseOrderSummaryModel,
  type SharedPurchaseOrderModel,
  type SupplierPhoneInputModel,
  type UpdatePurchaseOrderInputModel,
  updatePurchaseOrderInputModel,
  type WaitingItemModel,
} from "./model";


// an item's key, to tell two of one order apart: a product named, or its sub-category (its id, or while it's only a
// name that name under its category) and the whole pack size
const itemKey = (l: {
  productId?: string | null;
  subCategoryId: string | null;
  categoryId: string | null;
  categoryName: string | null;
  subCategoryName: string | null;
  packSize: number | null;
  packSizeCode: string | null;
  packCount: number | null;
}) =>
  l.productId ??
  `${l.subCategoryId ?? `${l.categoryId ?? l.categoryName}|${l.subCategoryName}`.toLowerCase()}|${l.packSize}|${l.packSizeCode}|${l.packCount}`;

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

  // a brand's save that hit a pack size already there: said in words
  private async wordConflict<T>(save: () => Promise<T>): Promise<T> {
    try {
      return await save();
    } catch (error) {
      const code = ((error as { cause?: { code?: string } })?.cause ?? (error as { code?: string }))?.code;
      if (code === "23505") throw new TRPCError({ code: "CONFLICT", message: "This product already exists." });
      throw error;
    }
  }

  // the items given, as the order keeps them: a saved sub-category by its id (a new item whose name is saved by now is
  // that one), else only the names, kept on the order till the goods arrive. Each with its pack size and GST %
  private async itemsIn(tx: Tx, lines: PurchaseOrderLineInputModel[]) {
    const out = [];
    for (const l of lines) {
      const at = (l.open ?? l.newItem)!;
      const size = { packSize: at.packSize, packSizeCode: at.packSizeCode, packCount: at.packCount };
      const { category, sub } = await placeIn(tx, {
        subCategoryId: l.open?.subCategoryId ?? null,
        categoryId: l.newItem?.categoryId ?? null,
        categoryName: l.newItem?.categoryName ?? null,
        subCategoryName: l.newItem?.subCategoryName ?? null,
      });
      if (l.open && !sub) throw new TRPCError({ code: "NOT_FOUND", message: "Sub-category not found." });
      // a category sold in one unit (kg, ltr ...) takes only that unit
      if (category) {
        const units = await tx.selectDistinct({ code: productsTable.packSizeCode }).from(productsTable).where(eq(productsTable.categoryId, category.id));
        if (units.length === 1 && units[0]!.code !== size.packSizeCode) throw new TRPCError({ code: "BAD_REQUEST", message: "This category's products are sold in another unit." });
      }
      out.push({
        categoryId: category?.id ?? null,
        categoryName: category?.name ?? l.newItem!.categoryName,
        subCategoryId: sub?.id ?? null,
        subCategoryName: sub?.name ?? l.newItem!.subCategoryName,
        ...size,
        quantity: l.quantity,
        gstRate: await gstOf(tx, sub?.id ?? null, size),
      });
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

  // a new order, as a sale order is made: a supplier picked (or kept by name and phone), its items (the
  // sub-category, pack size and how many: no brand or price); nothing is held, nothing moves until goods arrive
  async create(rawInput: CreatePurchaseOrderInputModel, actor: ActorModel): Promise<PurchaseOrderModel> {
    const input = createPurchaseOrderInputModel.parse(rawInput);
    // dated the day it's made (India), never typed
    const orderDate = indiaToday();
    this.checkExpected(input.expectedDeliveryDate, orderDate);
    const id = await db.transaction(async (tx) => {
      if (input.partyId) await this.supplierIn(tx, input.partyId);
      const items = await this.itemsIn(tx, input.lines);
      if (new Set(items.map(itemKey)).size !== items.length) throw new TRPCError({ code: "BAD_REQUEST", message: "Each pack size once." });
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
        })
        .returning({ id: purchaseOrdersTable.id });
      await tx.insert(purchaseOrderProductsTable).values(
        items.map(({ quantity, gstRate, ...item }) => ({ purchaseOrderId: order!.id, ...item, quantityOrdered: quantity, gstRate: String(gstRate) })),
      );
      return order!.id;
    });
    return this.get({ id });
  }

  // the items pending orders wait for that have no product yet (active or not), each once: a new order's dropdowns
  // offer them, so a name on one order isn't added again on the next
  async waiting(): Promise<WaitingItemModel[]> {
    const rows = await db
      .select({
        categoryId: categoriesTable.id,
        categoryName: sql<string>`coalesce(${categoriesTable.name}, ${purchaseOrderProductsTable.categoryName}, '')`,
        subCategoryId: subCategoriesTable.id,
        subCategoryName: sql<string>`coalesce(${subCategoriesTable.name}, ${purchaseOrderProductsTable.subCategoryName})`,
        packSize: purchaseOrderProductsTable.packSize,
        packSizeCode: purchaseOrderProductsTable.packSizeCode,
        packCount: purchaseOrderProductsTable.packCount,
      })
      .from(purchaseOrderProductsTable)
      .innerJoin(purchaseOrdersTable, eq(purchaseOrdersTable.id, purchaseOrderProductsTable.purchaseOrderId))
      .leftJoin(subCategoriesTable, eq(subCategoriesTable.id, purchaseOrderProductsTable.subCategoryId))
      .leftJoin(categoriesTable, sql`${categoriesTable.id} = coalesce(${subCategoriesTable.categoryId}, ${purchaseOrderProductsTable.categoryId})`)
      .leftJoin(
        productsTable,
        and(
          eq(productsTable.subCategoryId, purchaseOrderProductsTable.subCategoryId),
          eq(productsTable.packSize, purchaseOrderProductsTable.packSize),
          eq(productsTable.packSizeCode, purchaseOrderProductsTable.packSizeCode),
          eq(productsTable.packCount, purchaseOrderProductsTable.packCount),
          isNull(productsTable.deletedAt),
        ),
      )
      .where(and(eq(purchaseOrdersTable.status, "pending"), isNull(purchaseOrderProductsTable.productId), isNull(productsTable.id)));
    const items = rows.filter((r) => r.categoryName !== "").map((r) => ({ ...r, packSize: r.packSize!, packSizeCode: r.packSizeCode!, packCount: r.packCount! }));
    return [...new Map(items.map((r) => [itemKey(r), r])).values()];
  }

  // goods have come for an item with no product: the brand and GST % from the bill make it now (with no selling price),
  // along with its category and sub-category when they were only names on the order; every other order waiting for
  // those names gets them too. The same brand and pack size already there is used (an inactive one only when asked to
  // switch it back on). Gives back the product, to buy
  async addBrand(rawInput: AddOrderBrandInputModel, actor: ActorModel): Promise<{ productId: string }> {
    const input = addOrderBrandInputModel.parse(rawInput);
    return this.wordConflict(() =>
      db.transaction(async (tx) => {
        const [line] = await tx.select().from(purchaseOrderProductsTable).where(eq(purchaseOrderProductsTable.id, input.lineId));
        if (!line || line.productId) throw new TRPCError({ code: "NOT_FOUND", message: "Item not found." });
        await this.pendingIn(tx, line.purchaseOrderId);
        const { category, sub } = await placeIn(tx, line);
        const size = { packSize: line.packSize!, packSizeCode: line.packSizeCode!, packCount: line.packCount! };

        const [there] = sub
          ? await tx
              .select({ id: productsTable.id, isActive: productsTable.isActive })
              .from(productsTable)
              .where(
                and(
                  eq(productsTable.subCategoryId, sub.id),
                  sql`${productsTable.brand} = lower(${input.brand})`,
                  isNull(productsTable.name),
                  eq(productsTable.packSize, size.packSize),
                  eq(productsTable.packSizeCode, size.packSizeCode),
                  eq(productsTable.packCount, size.packCount),
                  isNull(productsTable.deletedAt),
                ),
              )
          : [];
        if (there && !there.isActive && !input.makeActive) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "This product is inactive." });

        // an inactive category or sub-category is switched back on with it
        if (category && !category.isActive) await tx.update(categoriesTable).set({ isActive: true }).where(eq(categoriesTable.id, category.id));
        if (sub && !sub.isActive) await tx.update(subCategoriesTable).set({ isActive: true }).where(eq(subCategoriesTable.id, sub.id));
        if (there) {
          if (!there.isActive) await tx.update(productsTable).set({ isActive: true }).where(eq(productsTable.id, there.id));
          return { productId: there.id };
        }
        const [id] = await this.products.createIn(
          tx,
          {
            fromPurchase: true,
            ...(category ? { categoryId: category.id } : { newCategoryName: line.categoryName! }),
            ...(sub ? { subCategoryId: sub.id } : { newSubCategoryName: line.subCategoryName! }),
            brand: input.brand,
            packs: [{ ...size, gstPercent: input.gstPercent }],
          },
          actor,
        );
        return { productId: id! };
      }),
    );
  }

  // a pending order changed, as a sale order is: its rows. A row kept (by its id) takes how many are still to come
  // (on top of what has arrived); its picks stay, and an older order's price. A row left out stops: it keeps only what has arrived,
  // and goes when nothing has. New rows are kept as when the order is made. The supplier, expected day and remarks stay; each change is kept for its History
  async update(rawInput: UpdatePurchaseOrderInputModel, actor: ActorModel): Promise<PurchaseOrderModel> {
    const input = updatePurchaseOrderInputModel.parse(rawInput);
    await db.transaction(async (tx) => {
      const order = await this.pendingIn(tx, input.id);

      // its rows as they are, and how many have arrived on each
      const old = await tx.select().from(purchaseOrderProductsTable).where(eq(purchaseOrderProductsTable.purchaseOrderId, order.id));
      // (changed or arrived since the form showed it: refused, the form asks about it)
      assertSeen(input.seen, old.map((l) => ({ id: l.id, quantity: l.quantityOrdered, moved: l.receivedQuantity })));
      const came = new Map(old.map((l) => [l.id, l.receivedQuantity]));
      const byId = new Map(old.map((l) => [l.id, l]));
      for (const l of input.lines) {
        if (l.lineId && !byId.has(l.lineId)) throw new TRPCError({ code: "NOT_FOUND", message: "A row of this order was not found." });
      }

      // the new rows
      const added = await this.itemsIn(tx, input.lines.filter((l) => l.lineId === null));
      const kept = new Map(input.lines.filter((l) => l.lineId !== null).map((l) => [l.lineId!, l]));

      // each pack size once: the rows that stay (kept, or stopped with something arrived) and the new ones
      const stays = old.filter((l) => kept.has(l.id) || (came.get(l.id) ?? 0) > 0);
      const keys = [...stays.map(itemKey), ...added.map(itemKey)];
      if (new Set(keys).size !== keys.length) throw new TRPCError({ code: "BAD_REQUEST", message: "Each pack size once." });
      if (keys.length === 0) throw new TRPCError({ code: "BAD_REQUEST", message: "Add an item." });

      // the rows after the change: each with how many are ordered (arrived + still to come), its rate and GST %
      const after = [
        ...stays.map((l) => {
          const edit = kept.get(l.id);
          const waits = edit ? edit.quantity : 0;
          return {
            old: l,
            add: null,
            quantity: (came.get(l.id) ?? 0) + waits,
            rate: l.rateBeforeGst === null ? null : Number(l.rateBeforeGst),
            gstRate: Number(l.gstRate),
            waits,
          };
        }),
        ...added.map((l) => ({
          old: null,
          add: l,
          quantity: l.quantity,
          rate: null,
          gstRate: l.gstRate,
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
        else {
          const { quantity: _, gstRate, ...item } = a.add!;
          await tx.insert(purchaseOrderProductsTable).values({ purchaseOrderId: order.id, ...item, gstRate: String(gstRate), ...figures });
        }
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
                : { ...a.add!, productId: null, rate: a.rate },
            ),
          ),
        },
      );
    });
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
          ), ${purchaseOrderProductsTable.categoryName})`,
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
