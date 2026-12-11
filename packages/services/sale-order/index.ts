import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, asc, count, db, desc, eq, gte, inArray, lte, sql } from "@repo/database";
import {
  partiesTable,
  partyAddressesTable,
  productPricesTable,
  productsTable,
  saleOrderProductsTable,
  saleOrdersTable,
  saleProductsTable,
  salesTable,
  subCategoriesTable,
  transactionsTable,
  deletedProductsTable,
  categoriesTable,
} from "@repo/database/schema";
import { anyProduct } from "../product/any-product";

import type { ActorModel } from "../accounts/model";
import { fromPaise, toPaise } from "../accounts/money";
import PartyService from "../party";
import { priceLines } from "../purchase-order";
import OrderEditService from "../order-edit";
import SettingService from "../setting";
import type { Tx } from "../stock/engine";
import { saleOrderDelivered, syncSaleOrderDispatched } from "./delivered";
import AssignedIdCounter from "../transaction/assigned-id";
import {
  type CreateSaleOrderInputModel,
  createSaleOrderInputModel,
  type CustomerPhoneInputModel,
  type ListSaleOrdersInputModel,
  openLineKey,
  type SaleOrderIdInputModel,
  type SaleOrderLineInputModel,
  type SaleOrderModel,
  type SaleOrderSummaryModel,
  type SharedSaleOrderModel,
  type UpdateSaleOrderInputModel,
  updateSaleOrderInputModel,
} from "./model";

// the day it is in India, as YYYY-MM-DD
const indiaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

// Sale orders (admin and staff): what a customer has asked us for. The ordered quantities are held back (reserved) from
// stock so they can't be promised twice; a cancel gives them back. The customer is a party picked from the list, or
// someone kept by name (and phone) on the order, who becomes a customer only if the sale is on credit
// a pack size's unit as read ("25 kg"), for an open row's name in the edits log
const UNIT = { KGS: "kg", LTR: "ltr", BOX: "box", PCS: "pcs" } as const;

export default class SaleOrderService {
  constructor(
    private readonly ids = new AssignedIdCounter(),
    private readonly settings = new SettingService(),
    private readonly parties = new PartyService(),
    private readonly edits = new OrderEditService(),
  ) {}

  // the customer: an active party
  private async customerIn(tx: Tx, partyId: string) {
    const [party] = await tx.select().from(partiesTable).where(eq(partiesTable.id, partyId));
    if (!party) throw new TRPCError({ code: "NOT_FOUND", message: "Customer not found." });
    if (!party.isActive) throw new TRPCError({ code: "PRECONDITION_FAILED", message: `${party.name} is inactive.` });
    return party;
  }

  // each item's product, locked in id order (so two saves never wait on each other): active, not deleted, with a GST %
  // set; with how many are free (not held for any order), which is what the line can hold. More than that may be
  // ordered: the rest is short until stock comes in
  private async productsIn(tx: Tx, lines: { productId: string }[]) {
    const ids = [...lines.map((l) => l.productId)].sort();
    const rows = await tx
      .select({ id: productsTable.id, brand: productsTable.brand, isActive: productsTable.isActive, deletedAt: productsTable.deletedAt, free: productsTable.unreservedQuantity })
      .from(productsTable)
      .where(inArray(productsTable.id, ids))
      .orderBy(asc(productsTable.id))
      .for("update");
    const gst = await tx
      .select({ productId: productPricesTable.productId, gst: productPricesTable.gstPercent, price: productPricesTable.priceAfterGst })
      .from(productPricesTable)
      .where(inArray(productPricesTable.productId, ids));
    const byId = new Map(rows.map((r) => [r.id, r]));
    const gstOf = new Map(gst.map((g) => [g.productId, g.gst]));
    const priced = new Set(gst.filter((g) => g.price != null).map((g) => g.productId));
    return lines.map((l) => {
      const row = byId.get(l.productId);
      if (!row || row.deletedAt) throw new TRPCError({ code: "NOT_FOUND", message: "Product not found." });
      if (!row.isActive) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "An item is inactive." });
      const rate = gstOf.get(l.productId);
      if (rate == null) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Set the GST % for every item first." });
      // added from a purchase order and not priced yet: it can't be sold until it is
      if (!priced.has(l.productId)) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Set the selling price for every item first." });
      return { rate: Number(rate), free: Math.max(0, row.free) };
    });
  }

  // each row's GST %: a named product's from productsIn; an open row's (no brand) from the sub-category's active, priced
  // pack sizes of that size, which must all share one GST % (it holds nothing, so any quantity may be asked). Also each
  // open row's sub-category name, kept on the line, and each named row's free stock
  private async ratesFor(tx: Tx, lines: SaleOrderLineInputModel[]) {
    const named = lines.filter((l) => l.productId !== null).map((l) => ({ ...l, productId: l.productId! }));
    const namedRates = await this.productsIn(tx, named);
    const out: { rate: number; free: number; subCategoryName: string | null }[] = [];
    let n = 0;
    for (const l of lines) {
      if (l.productId !== null) {
        out.push({ ...namedRates[n++]!, subCategoryName: null });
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
            sql`${productPricesTable.priceAfterGst} IS NOT NULL`,
            sql`${productPricesTable.gstPercent} IS NOT NULL`,
          ),
        );
      if (packs.length === 0) throw new TRPCError({ code: "NOT_FOUND", message: "No brand sells that pack size." });
      const gsts = new Set(packs.map((p) => Number(p.gst)));
      if (gsts.size > 1) throw new TRPCError({ code: "PRECONDITION_FAILED", message: `Brands of ${sub.name} differ in GST %. Pick the brand.` });
      out.push({ rate: [...gsts][0]!, free: 0, subCategoryName: sub.name });
    }
    return out;
  }

  // hold quantities back from stock (each line's held), or (give back) return them
  // (an open row, with no product, holds nothing)
  private async hold(tx: Tx, lines: { productId: string | null; held: number }[], give: 1 | -1) {
    for (const l of lines) {
      if (!l.productId || l.held === 0) continue;
      const n = l.held * give;
      await tx
        .update(productsTable)
        .set({ reservedQuantity: sql`${productsTable.reservedQuantity} + ${n}`, unreservedQuantity: sql`${productsTable.unreservedQuantity} - ${n}` })
        .where(eq(productsTable.id, l.productId));
    }
  }

  async create(rawInput: CreateSaleOrderInputModel, actor: ActorModel): Promise<SaleOrderModel> {
    const input = createSaleOrderInputModel.parse(rawInput);
    // dated the day it's made (India), never typed
    const orderDate = indiaToday();
    if (input.expectedDeliveryDate && input.expectedDeliveryDate < orderDate) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Delivery can't be before the order date." });
    }
    const id = await db.transaction(async (tx) => {
      if (input.partyId) await this.customerIn(tx, input.partyId);
      const rows = await this.ratesFor(tx, input.lines);
      const rates = rows.map((r) => r.rate);
      // each named row holds what's free, up to its quantity; the rest is short
      const held = input.lines.map((l, i) => (l.productId ? Math.min(l.quantity, rows[i]!.free) : 0));
      const p = priceLines(
        // a row with no price counts as nothing in the totals
        input.lines.map((l, i) => ({ quantity: l.quantity, rate: l.rateBeforeGst ?? 0, discount: l.discount, gstRate: rates[i]! })),
        // no discount on a sale order
        0,
      );
      const [order] = await tx
        .insert(saleOrdersTable)
        .values({
          orderId: await this.ids.next(tx, "SO", new Date(`${orderDate}T12:00:00+05:30`)),
          partyId: input.partyId,
          customerName: input.customer?.name ?? null,
          customerPhone: input.customer?.phone ?? null,
          // where to deliver, for someone kept by name (when it was asked)
          ...(input.customer?.address
            ? {
                customerAddressLine1: input.customer.address.addressLine1 || null,
                customerLandmark: input.customer.address.landmark,
                customerCity: input.customer.address.city,
                customerDistrict: input.customer.address.district,
                customerState: input.customer.address.state,
                customerStateCode: input.customer.address.stateCode,
                customerPostalCode: input.customer.address.postalCode,
              }
            : {}),
          orderedById: actor.id,
          orderedByName: actor.name.slice(0, 255),
          orderDate,
          expectedDeliveryDate: input.expectedDeliveryDate,
          remarks: input.remarks || null,
          subtotal: fromPaise(p.subtotal),
          discountAmount: fromPaise(p.off),
          gstAmount: fromPaise(p.gst),
          // rounded to the rupee, as a sale's (the round off is the difference, worked out where it's shown)
          totalAmount: fromPaise(Math.round(p.total / 100) * 100),
        })
        .returning({ id: saleOrdersTable.id });
      await tx.insert(saleOrderProductsTable).values(
        input.lines.map((l, i) => ({
          saleOrderId: order!.id,
          productId: l.productId,
          // an open row: its sub-category and pack size
          subCategoryId: l.open?.subCategoryId ?? null,
          subCategoryName: rows[i]!.subCategoryName,
          packSize: l.open?.packSize ?? null,
          packSizeCode: l.open?.packSizeCode ?? null,
          packCount: l.open?.packCount ?? null,
          quantityOrdered: l.quantity,
          heldQuantity: held[i]!,
          rateBeforeGst: l.rateBeforeGst == null ? null : fromPaise(toPaise(l.rateBeforeGst)),
          discountAmount: fromPaise(toPaise(l.discount)),
          gstRate: String(rates[i]),
          gstAmount: fromPaise(p.priced[i]!.gst),
        })),
      );
      await this.hold(tx, input.lines.map((l, i) => ({ productId: l.productId, held: held[i]! })), 1);
      return order!.id;
    });
    return this.get({ id });
  }

  // how many of each item have gone out on the order, from its sales that still stand (a cancelled one doesn't count)
  private delivered(tx: Tx, orderId: string) {
    return saleOrderDelivered(tx, orderId);
  }

  // a pending order changed: its rows. A row kept (by its id) takes its new price and how many are still to go out (on
  // top of what has gone out); its picks stay. A row left out stops: it keeps only what has gone out, and goes when
  // nothing has. New rows are checked as when the order was made. Every product it touches is locked in id order, what
  // it held is given back, then each named row holds what's free, up to what it still waits for. The customer, expected
  // day and remarks stay; each change is kept for its History
  async update(rawInput: UpdateSaleOrderInputModel, actor: ActorModel): Promise<SaleOrderModel> {
    const input = updateSaleOrderInputModel.parse(rawInput);
    await db.transaction(async (tx) => {
      const [order] = await tx.select().from(saleOrdersTable).where(eq(saleOrdersTable.id, input.id)).for("update");
      if (!order) throw new TRPCError({ code: "NOT_FOUND", message: "Order not found." });
      if (order.status !== "pending") throw new TRPCError({ code: "PRECONDITION_FAILED", message: `This order is ${order.status}.` });

      // its rows as they are, and how many have gone out on each
      const old = await tx.select().from(saleOrderProductsTable).where(eq(saleOrderProductsTable.saleOrderId, order.id));
      const went = new Map(old.map((l) => [l.id, l.dispatchedQuantity]));
      const byId = new Map(old.map((l) => [l.id, l]));
      for (const l of input.lines) {
        if (l.lineId && !byId.has(l.lineId)) throw new TRPCError({ code: "NOT_FOUND", message: "A row of this order was not found." });
      }

      // the new rows: their products (or sub-category and pack size) checked, each with its GST % and free stock
      const added = input.lines.filter((l) => l.lineId === null);
      const kept = new Map(input.lines.filter((l) => l.lineId !== null).map((l) => [l.lineId!, l]));

      // each pack size once: the rows that stay (kept, or stopped with something gone out) and the new ones
      const stays = old.filter((l) => kept.has(l.id) || (went.get(l.id) ?? 0) > 0);
      const keys = [
        ...stays.map((l) => l.productId ?? `open:${l.subCategoryId}|${l.packSize}|${l.packSizeCode}|${l.packCount}`),
        ...added.map((l) => l.productId ?? `open:${openLineKey(l.open!)}`),
      ];
      if (new Set(keys).size !== keys.length) throw new TRPCError({ code: "BAD_REQUEST", message: "Each pack size once." });
      if (keys.length === 0) throw new TRPCError({ code: "BAD_REQUEST", message: "Add an item." });

      // every product it touches locked in id order, then what it held given back
      const touched = [...new Set([...old.flatMap((l) => (l.productId ? [l.productId] : [])), ...added.flatMap((l) => (l.productId ? [l.productId] : []))])].sort();
      if (touched.length) await tx.select({ id: productsTable.id }).from(productsTable).where(inArray(productsTable.id, touched)).orderBy(asc(productsTable.id)).for("update");
      await this.hold(tx, old.map((l) => ({ productId: l.productId, held: l.heldQuantity })), -1);
      const rows = await this.ratesFor(tx, added.map((l) => ({ ...l, discount: 0 })));
      // what's free of each kept product now (after what it held came back)
      const keptIds = stays.flatMap((l) => (l.productId ? [l.productId] : []));
      const freeOf = new Map(
        keptIds.length
          ? (await tx.select({ id: productsTable.id, free: productsTable.unreservedQuantity }).from(productsTable).where(inArray(productsTable.id, keptIds))).map((r) => [r.id, Math.max(0, r.free)])
          : [],
      );

      // the rows after the change: each with how many are ordered (gone out + still to go), its rate and GST %, and
      // how many it holds (a named row: what's free, up to what it still waits for)
      const after = [
        ...stays.map((l) => {
          const gone = went.get(l.id) ?? 0;
          const edit = kept.get(l.id);
          const waits = edit ? edit.quantity : 0;
          return {
            old: l,
            quantity: gone + waits,
            rate: edit ? edit.rateBeforeGst : l.rateBeforeGst === null ? null : Number(l.rateBeforeGst),
            gstRate: Number(l.gstRate),
            held: l.productId ? Math.min(waits, freeOf.get(l.productId) ?? 0) : 0,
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
          held: l.productId ? Math.min(l.quantity, rows[i]!.free) : 0,
          waits: l.quantity,
        })),
      ];
      const p = priceLines(
        after.map((a) => ({ quantity: a.quantity, rate: a.rate ?? 0, discount: 0, gstRate: a.gstRate })),
        0,
      );

      // the rows saved: kept ones changed in place, stopped ones with nothing gone out deleted, new ones added
      const gone = old.filter((l) => !stays.includes(l));
      if (gone.length) await tx.delete(saleOrderProductsTable).where(inArray(saleOrderProductsTable.id, gone.map((l) => l.id)));
      for (const [i, a] of after.entries()) {
        const figures = {
          quantityOrdered: a.quantity,
          heldQuantity: a.held,
          rateBeforeGst: a.rate === null ? null : fromPaise(toPaise(a.rate)),
          discountAmount: "0.00",
          gstAmount: fromPaise(p.priced[i]!.gst),
        };
        if (a.old) await tx.update(saleOrderProductsTable).set(figures).where(eq(saleOrderProductsTable.id, a.old.id));
        else
          await tx.insert(saleOrderProductsTable).values({
            saleOrderId: order.id,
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
      await this.hold(tx, after.map((a) => ({ productId: a.old ? a.old.productId : a.add!.productId, held: a.held })), 1);
      // (a new row of any brand may already count what earlier sales carried)
      if (added.length) await syncSaleOrderDispatched(tx, order.id);
      await tx
        .update(saleOrdersTable)
        .set({
          subtotal: fromPaise(p.subtotal),
          discountAmount: "0.00",
          gstAmount: fromPaise(p.gst),
          // rounded to the rupee, as a sale's
          totalAmount: fromPaise(Math.round(p.total / 100) * 100),
          // nothing left to wait for (each row cut to what has gone out): done
          status: after.every((a) => a.waits === 0) ? "completed" : "pending",
        })
        .where(eq(saleOrdersTable.id, order.id));

      // what changed, kept for its History: each row by its product, or (any brand) its name
      const openName = (subCategoryName: string | null, size: number | null, code: string | null, count: number | null) =>
        `${subCategoryName ?? ""} ${size ?? ""} ${UNIT[(code ?? "KGS") as keyof typeof UNIT]}${(count ?? 1) > 1 ? ` × ${count}` : ""}`.trim();
      const snapshot = (lines: { productId: string | null; subCategoryName: string | null; packSize: number | null; packSizeCode: string | null; packCount: number | null; quantity: number; rate: number | null }[]) =>
        lines.map((l) => ({
          productId: l.productId,
          itemName: l.productId ? null : openName(l.subCategoryName, l.packSize, l.packSizeCode, l.packCount),
          quantity: l.quantity,
          rate: l.rate,
        }));
      const discount = Number(order.discountAmount);
      await this.edits.record(
        tx,
        { kind: "sale", id: order.id },
        actor,
        {
          party: "",
          expected: order.expectedDeliveryDate,
          discount,
          remarks: order.remarks,
          lines: snapshot(old.map((l) => ({ ...l, quantity: l.quantityOrdered, rate: l.rateBeforeGst === null ? null : Number(l.rateBeforeGst) }))),
        },
        {
          party: "",
          expected: order.expectedDeliveryDate,
          discount: 0,
          remarks: order.remarks,
          lines: snapshot(
            after.map((a) =>
              a.old
                ? { ...a.old, quantity: a.quantity, rate: a.rate }
                : { productId: a.add!.productId, subCategoryName: a.subCategoryName, packSize: a.add!.open?.packSize ?? null, packSizeCode: a.add!.open?.packSizeCode ?? null, packCount: a.add!.open?.packCount ?? null, quantity: a.quantity, rate: a.rate },
            ),
          ),
        },
      );
    });
    return this.get({ id: input.id });
  }

  // a pending order called off: what it still holds back goes back to stock
  async cancel(input: SaleOrderIdInputModel): Promise<SaleOrderModel> {
    await db.transaction(async (tx) => {
      const [order] = await tx.select().from(saleOrdersTable).where(eq(saleOrdersTable.id, input.id)).for("update");
      if (!order) throw new TRPCError({ code: "NOT_FOUND", message: "Order not found." });
      if (order.status !== "pending") throw new TRPCError({ code: "PRECONDITION_FAILED", message: `This order is ${order.status}.` });
      const lines = await tx
        .select({ productId: saleOrderProductsTable.productId, held: saleOrderProductsTable.heldQuantity })
        .from(saleOrderProductsTable)
        .where(eq(saleOrderProductsTable.saleOrderId, order.id))
        .orderBy(asc(saleOrderProductsTable.productId));
      // (an open row holds nothing to give back)
      const named = lines.filter((l): l is { productId: string; held: number } => l.productId !== null);
      if (named.length > 0) await tx.select({ id: productsTable.id }).from(productsTable).where(inArray(productsTable.id, named.map((l) => l.productId))).orderBy(asc(productsTable.id)).for("update");
      await this.hold(tx, named, -1);
      await tx.update(saleOrderProductsTable).set({ heldQuantity: 0 }).where(eq(saleOrderProductsTable.saleOrderId, order.id));
      await tx.update(saleOrdersTable).set({ status: "cancelled" }).where(eq(saleOrdersTable.id, order.id));
    });
    return this.get(input);
  }

  // the customer's WhatsApp number, typed when the order is shared: kept on the customer if they have no phone yet, or
  // on the order for someone kept by name
  async saveCustomerPhone(input: CustomerPhoneInputModel) {
    await db.transaction(async (tx) => {
      const [order] = await tx.select({ partyId: saleOrdersTable.partyId, phone: saleOrdersTable.customerPhone }).from(saleOrdersTable).where(eq(saleOrdersTable.id, input.id));
      if (!order) throw new TRPCError({ code: "NOT_FOUND", message: "Order not found." });
      if (order.partyId) return this.parties.addPhoneIn(tx, order.partyId, input.phone);
      if (!order.phone) await tx.update(saleOrdersTable).set({ customerPhone: input.phone }).where(eq(saleOrdersTable.id, input.id));
    });
  }

  // the order as a document: the order, our details on top, and the customer's short name, phone and address (a
  // customer's default one, or where to deliver kept on the order for someone kept by name)
  async document(input: SaleOrderIdInputModel): Promise<SharedSaleOrderModel> {
    const order = await this.get(input);
    const [kept] = await db.select().from(saleOrdersTable).where(eq(saleOrdersTable.id, input.id));
    const partyId = order.customer.partyId;
    const [party] = partyId ? await db.select({ shortName: partiesTable.shortName }).from(partiesTable).where(eq(partiesTable.id, partyId)) : [];
    const [a] = partyId
      ? await db
          .select()
          .from(partyAddressesTable)
          .where(and(eq(partyAddressesTable.partyId, partyId), eq(partyAddressesTable.isActive, true), eq(partyAddressesTable.isDefault, true)))
      : [];
    return {
      order,
      company: await this.settings.get("company"),
      customer: {
        shortName: party?.shortName ?? null,
        phone: order.customer.phone,
        address: a
          ? { line1: a.addressLine1, line2: a.addressLine2, landmark: a.landmark, city: a.city, district: a.district, state: a.state, stateCode: a.stateCode, postalCode: a.postalCode, gstin: a.gstin }
          : kept?.customerCity && kept.customerState && kept.customerStateCode && kept.customerPostalCode
            ? { line1: kept.customerAddressLine1 ?? "", line2: null, landmark: kept.customerLandmark, city: kept.customerCity, district: kept.customerDistrict, state: kept.customerState, stateCode: kept.customerStateCode, postalCode: kept.customerPostalCode, gstin: null }
            : null,
      },
    };
  }

  // the order as first placed, as a document: today's order with its edits undone, newest first (an item added taken
  // off, one removed put back, each quantity, rate, expected day and remarks as it was before). A removed product is
  // named as it is now (listed or deleted); a removed row of any brand from the name its edit kept
  async original(input: SaleOrderIdInputModel): Promise<SharedSaleOrderModel> {
    const doc = await this.document(input);
    const o = doc.order;
    type Line = (typeof o.lines)[number];
    const openName = (l: Pick<Line, "title" | "packSize" | "packSizeCode" | "packCount">) =>
      `${l.title} ${l.packSize} ${UNIT[l.packSizeCode]}${l.packCount > 1 ? ` × ${l.packCount}` : ""}`.trim();
    const keyOf = (l: Line) => l.productId ?? `name:${openName(l).toLowerCase()}`;
    const changeKey = (c: { productId: string | null; itemName: string | null }) => c.productId ?? `name:${(c.itemName ?? "").toLowerCase()}`;
    // a line put back: bare figures (the document shows only its names and quantity)
    const bare = { discount: 0, orderDiscountShare: 0, gstRate: 0, gstAmount: 0, total: null, delivered: 0, held: 0 };
    const productLine = async (productId: string, quantity: number, rate: number | null): Promise<Line | null> => {
      const [p] = await db
        .select({
          brand: anyProduct.brand,
          name: anyProduct.name,
          packSize: anyProduct.packSize,
          packCount: anyProduct.packCount,
          packSizeCode: anyProduct.packSizeCode,
          category: anyProduct.categoryName,
          subCategory: sql<string | null>`coalesce((select s.name from ${subCategoriesTable} s where s.id = ${productsTable.subCategoryId}), ${deletedProductsTable.subCategoryName})`,
        })
        .from(sql`(select ${productId}::uuid as id) as wanted`)
        .leftJoin(productsTable, sql`${productsTable.id} = wanted.id`)
        .leftJoin(deletedProductsTable, sql`${deletedProductsTable.id} = wanted.id`)
        .leftJoin(categoriesTable, eq(categoriesTable.id, productsTable.categoryId));
      if (!p?.brand) return null;
      return { ...bare, id: randomUUID(), productId, subCategoryId: null, category: p.category ?? "", subCategory: p.subCategory ?? "", title: [p.brand, p.name].filter(Boolean).join(" "), packSize: p.packSize, packCount: p.packCount, packSizeCode: p.packSizeCode, quantity, rateBeforeGst: rate };
    };
    // a row of any brand put back, from its kept name ("Sona masoori 25 kg × 2"): its sub-category (and that one's
    // category, when it's still listed) and pack size
    const openLine = async (itemName: string, quantity: number, rate: number | null): Promise<Line | null> => {
      const m = /^(.*) (\d+(?:\.\d+)?) (kg|ltr|box|pcs)(?: × (\d+))?$/.exec(itemName);
      if (!m) return null;
      const code = (Object.keys(UNIT) as (keyof typeof UNIT)[]).find((k) => UNIT[k] === m[3])!;
      const [sub] = await db
        .select({ id: subCategoriesTable.id, category: categoriesTable.name })
        .from(subCategoriesTable)
        .innerJoin(categoriesTable, eq(categoriesTable.id, subCategoriesTable.categoryId))
        .where(sql`lower(${subCategoriesTable.name}) = lower(${m[1]!})`);
      return { ...bare, id: randomUUID(), productId: null, subCategoryId: sub?.id ?? null, category: sub?.category ?? "", subCategory: m[1]!, title: m[1]!, packSize: Number(m[2]), packCount: Number(m[4] ?? 1), packSizeCode: code, quantity, rateBeforeGst: rate };
    };

    let lines: Line[] = o.lines.map((l) => ({ ...l }));
    let expected = o.expectedDeliveryDate;
    let remarks = o.remarks;
    for (const e of [...o.edits].reverse()) {
      for (const c of e.changes) {
        const at = lines.findIndex((l) => keyOf(l) === changeKey(c));
        const num = (v: string | null) => (v === null ? null : Number(v));
        if (c.field === "item_added") lines = lines.filter((_, i) => i !== at);
        else if (c.field === "item_removed" && at === -1) {
          const rate = num(e.changes.find((x) => x.field === "rate" && changeKey(x) === changeKey(c))?.from ?? null);
          const back = c.productId ? await productLine(c.productId, Number(c.from ?? 0), rate) : await openLine(c.itemName ?? "", Number(c.from ?? 0), rate);
          if (back) lines.push(back);
        } else if (c.field === "quantity" && at !== -1) lines[at] = { ...lines[at]!, quantity: Number(c.from ?? 0) };
        else if (c.field === "rate" && at !== -1) lines[at] = { ...lines[at]!, rateBeforeGst: num(c.from) };
        else if (c.field === "expected_delivery") expected = c.from;
        else if (c.field === "remarks") remarks = c.from;
      }
    }
    return { ...doc, order: { ...o, lines, itemCount: lines.length, expectedDeliveryDate: expected, remarks, totalAmount: null } };
  }

  // the orders, newest first (by status, customer and days ordered): number, status, who it's for and how many products
  async list(input: ListSaleOrdersInputModel): Promise<SaleOrderSummaryModel[]> {
    const items = db
      .select({
        saleOrderId: saleOrderProductsTable.saleOrderId,
        n: count().as("n"),
        // its items with no price: then it has no total
        unpriced: sql<number>`count(*) filter (where ${saleOrderProductsTable.rateBeforeGst} is null)`.mapWith(Number).as("unpriced"),
        // its products with something still to go out
        left: sql<number>`count(*) filter (where ${saleOrderProductsTable.dispatchedQuantity} < ${saleOrderProductsTable.quantityOrdered})`.mapWith(Number).as("left"),
      })
      .from(saleOrderProductsTable)
      .groupBy(saleOrderProductsTable.saleOrderId)
      .as("items");
    const rows = await db
      .select({ o: saleOrdersTable, partyName: partiesTable.name, partyPhone: partiesTable.phone, partyCity: partyAddressesTable.city, n: items.n, unpriced: items.unpriced, left: items.left })
      .from(saleOrdersTable)
      .leftJoin(partiesTable, eq(partiesTable.id, saleOrdersTable.partyId))
      // the customer's default address, for its town
      .leftJoin(
        partyAddressesTable,
        and(eq(partyAddressesTable.partyId, saleOrdersTable.partyId), eq(partyAddressesTable.isActive, true), eq(partyAddressesTable.isDefault, true)),
      )
      .leftJoin(items, eq(items.saleOrderId, saleOrdersTable.id))
      .where(
        and(
          input.status ? eq(saleOrdersTable.status, input.status) : undefined,
          input.partyId ? eq(saleOrdersTable.partyId, input.partyId) : undefined,
          input.from ? gte(saleOrdersTable.orderDate, input.from) : undefined,
          input.to ? lte(saleOrdersTable.orderDate, input.to) : undefined,
        ),
      )
      .orderBy(desc(saleOrdersTable.orderDate), desc(saleOrdersTable.orderId));
    return rows.map(({ o, partyName, partyPhone, partyCity, n, unpriced, left }) => ({
      id: o.id,
      orderId: o.orderId,
      orderDate: o.orderDate,
      expectedDeliveryDate: o.expectedDeliveryDate,
      status: o.status,
      customer: {
        partyId: o.partyId,
        name: o.partyId ? (partyName ?? "") : (o.customerName ?? ""),
        phone: o.partyId ? (partyPhone ?? null) : o.customerPhone,
      },
      city: o.partyId ? (partyCity ?? null) : o.customerCity,
      itemCount: Number(n ?? 0),
      // (only while it's pending)
      remainingCount: o.status === "pending" ? Number(left ?? 0) : 0,
      totalAmount: Number(unpriced ?? 0) > 0 ? null : Number(o.totalAmount),
    }));
  }

  // one order in full: who it's for and its items with their figures
  async get(input: SaleOrderIdInputModel): Promise<SaleOrderModel> {
    const [row] = await db
      .select({ o: saleOrdersTable, partyName: partiesTable.name, partyPhone: partiesTable.phone })
      .from(saleOrdersTable)
      .leftJoin(partiesTable, eq(partiesTable.id, saleOrdersTable.partyId))
      .where(eq(saleOrdersTable.id, input.id));
    if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Order not found." });
    const { o } = row;
    const lines = await db
      // each line's pack size, listed or deleted, and its category's and sub-category's names (an open line's: its own
      // sub-category, and that one's category)
      .select({
        l: saleOrderProductsTable,
        brand: anyProduct.brand,
        name: anyProduct.name,
        packSize: anyProduct.packSize,
        packCount: anyProduct.packCount,
        packSizeCode: anyProduct.packSizeCode,
        category: sql<string | null>`coalesce(${anyProduct.categoryName}, (
          select c.name from ${subCategoriesTable} s join ${categoriesTable} c on c.id = s.category_id
          where s.id = ${saleOrderProductsTable.subCategoryId}
        ))`,
        subCategory: sql<string | null>`coalesce(
          (select s.name from ${subCategoriesTable} s where s.id = ${productsTable.subCategoryId}),
          ${deletedProductsTable.subCategoryName},
          ${saleOrderProductsTable.subCategoryName}
        )`,
      })
      .from(saleOrderProductsTable)
      .leftJoin(productsTable, eq(productsTable.id, saleOrderProductsTable.productId))
      .leftJoin(deletedProductsTable, eq(deletedProductsTable.id, saleOrderProductsTable.productId))
      .leftJoin(categoriesTable, eq(categoriesTable.id, productsTable.categoryId))
      .where(eq(saleOrderProductsTable.saleOrderId, o.id))
      .orderBy(saleOrderProductsTable.createdAt, saleOrderProductsTable.id);
    // the sales made from it that still stand (each one dispatch), and what each carried
    const sales = await db
      .select({ saleId: salesTable.id, transactionId: transactionsTable.id, assignedId: transactionsTable.assignedId, dateTime: transactionsTable.dateTime, vehicleNumber: salesTable.vehicleNumber })
      .from(salesTable)
      .innerJoin(transactionsTable, eq(transactionsTable.id, salesTable.transactionId))
      .where(and(eq(salesTable.orderId, o.id), eq(transactionsTable.status, "active")))
      .orderBy(transactionsTable.dateTime);
    const carried = sales.length
      ? await db
          .select({ saleId: saleProductsTable.saleId, productId: saleProductsTable.productId, quantity: saleProductsTable.quantity })
          .from(saleProductsTable)
          .where(inArray(saleProductsTable.saleId, sales.map((x) => x.saleId)))
      : [];
    // the figures again, for each line's share of the order discount
    const p = priceLines(
      lines.map(({ l }) => ({ quantity: l.quantityOrdered, rate: Number(l.rateBeforeGst ?? 0), discount: Number(l.discountAmount), gstRate: Number(l.gstRate) })),
      Number(o.discountAmount),
    );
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
      // none: no price agreed
      rateBeforeGst: l.rateBeforeGst == null ? null : Number(l.rateBeforeGst),
      discount: Number(l.discountAmount),
      orderDiscountShare: p.priced[i]!.share / 100,
      gstRate: Number(l.gstRate),
      gstAmount: Number(l.gstAmount),
      total: l.rateBeforeGst == null ? null : (p.priced[i]!.value - p.priced[i]!.share + p.priced[i]!.gst) / 100,
      // how many have gone out on it, as kept on the row
      delivered: l.dispatchedQuantity,
      held: l.heldQuantity,
    }));
    return {
      id: o.id,
      orderId: o.orderId,
      orderDate: o.orderDate,
      expectedDeliveryDate: o.expectedDeliveryDate,
      status: o.status,
      customer: {
        partyId: o.partyId,
        name: o.partyId ? (row.partyName ?? "") : (o.customerName ?? ""),
        phone: o.partyId ? (row.partyPhone ?? null) : o.customerPhone,
      },
      deliveryAddress:
        !o.partyId && o.customerCity && o.customerState && o.customerStateCode && o.customerPostalCode
          ? {
              addressLine1: o.customerAddressLine1 ?? "",
              landmark: o.customerLandmark ?? "",
              city: o.customerCity,
              district: o.customerDistrict ?? "",
              state: o.customerState,
              stateCode: o.customerStateCode,
              postalCode: o.customerPostalCode,
            }
          : null,
      itemCount: items.length,
      totalAmount: items.some((l) => l.rateBeforeGst === null) ? null : Number(o.totalAmount),
      lines: items,
      subtotal: Number(o.subtotal),
      orderDiscount: Number(o.discountAmount),
      gstAmount: Number(o.gstAmount),
      remarks: o.remarks,
      orderedByName: o.orderedByName,
      deliveries: sales.map((x) => {
        const mine = carried.filter((c) => c.saleId === x.saleId);
        return {
          transactionId: x.transactionId,
          assignedId: x.assignedId,
          dateTime: x.dateTime,
          quantity: mine.reduce((a, c) => a + c.quantity, 0),
          vehicleNumber: x.vehicleNumber,
          items: mine.map((c) => ({ productId: c.productId, quantity: c.quantity })),
        };
      }),
      edits: await this.edits.listFor(db, { kind: "sale", id: o.id }),
      createdAt: o.createdAt,
      // a cancel is the order's last change
      cancelledAt: o.status === "cancelled" ? o.updatedAt : null,
    };
  }
}
