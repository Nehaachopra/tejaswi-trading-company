import { asc, eq, sql } from "@repo/database";
import { categoriesTable, deletedProductsTable, orderEditsTable, productPricesTable, productsTable, subCategoriesTable } from "@repo/database/schema";

import type { ActorModel } from "../accounts/model";
import { anyProduct } from "../product/any-product";
import { toPaise } from "../accounts/money";
import type { Tx } from "../stock/engine";
import type { OrderEditField, OrderEditModel } from "./model";

// an order as an edit compares it: who it's with (by name), the expected day, the discount, remarks and its items
export type OrderSnapshot = {
  party: string;
  expected: string | null;
  discount: number;
  remarks: string | null;
  // each item: its product, or (a sale order row of any brand) its name; its rate none when no price was agreed
  lines: { productId: string | null; itemName?: string | null; quantity: number; rate: number | null }[];
};

// which order: a purchase order or a sale order
export type OrderRef = { kind: "purchase" | "sale"; id: string };

type Change = { field: OrderEditField; productId: string | null; itemName: string | null; from: string | null; to: string | null };

// a rupee figure as it's kept on a change: two places ("1850.00"); none for no price
const money = (n: number | null) => (n === null ? null : (toPaise(n) / 100).toFixed(2));
// an item as a change names it, and as items are matched before and after
const named = (l: OrderSnapshot["lines"][number]) => ({ productId: l.productId, itemName: l.productId ? null : (l.itemName ?? "").slice(0, 100) });
const itemKey = (l: OrderSnapshot["lines"][number]) => l.productId ?? `name:${l.itemName ?? ""}`;
// remarks fit the column
const clip = (v: string | null) => (v == null ? null : v.slice(0, 1000));

// what changed between an order before and after a save: items put on and taken off, each kept item's quantity and
// rate, then who it's with, the expected day, the discount and remarks
export function orderChanges(before: OrderSnapshot, after: OrderSnapshot): Change[] {
  const out: Change[] = [];
  const none = { productId: null, itemName: null };
  const was = new Map(before.lines.map((l) => [itemKey(l), l]));
  const now = new Map(after.lines.map((l) => [itemKey(l), l]));
  for (const l of after.lines) {
    const old = was.get(itemKey(l));
    if (!old) {
      out.push({ field: "item_added", ...named(l), from: null, to: String(l.quantity) });
      continue;
    }
    if (old.quantity !== l.quantity) out.push({ field: "quantity", ...named(l), from: String(old.quantity), to: String(l.quantity) });
    if (money(old.rate) !== money(l.rate)) out.push({ field: "rate", ...named(l), from: money(old.rate), to: money(l.rate) });
  }
  for (const l of before.lines) {
    if (!now.has(itemKey(l))) out.push({ field: "item_removed", ...named(l), from: String(l.quantity), to: null });
  }
  if (before.party !== after.party) out.push({ field: "party", ...none, from: before.party, to: after.party });
  if ((before.expected ?? null) !== (after.expected ?? null)) out.push({ field: "expected_delivery", ...none, from: before.expected, to: after.expected });
  if (toPaise(before.discount) !== toPaise(after.discount)) out.push({ field: "discount", ...none, from: money(before.discount), to: money(after.discount) });
  if ((before.remarks ?? "") !== (after.remarks ?? "")) out.push({ field: "remarks", ...none, from: clip(before.remarks || null), to: clip(after.remarks || null) });
  return out;
}

// an order's edits: kept with each save (one row per change), and read back for its History
export default class OrderEditService {
  // a save's changes, under one edit id; nothing when nothing changed
  async record(tx: Tx, order: OrderRef, actor: ActorModel, before: OrderSnapshot, after: OrderSnapshot) {
    const changes = orderChanges(before, after);
    if (changes.length === 0) return;
    const editId = crypto.randomUUID();
    await tx.insert(orderEditsTable).values(
      changes.map((c) => ({
        editId,
        purchaseOrderId: order.kind === "purchase" ? order.id : null,
        saleOrderId: order.kind === "sale" ? order.id : null,
        editedById: actor.id,
        editedByName: actor.name.slice(0, 255),
        field: c.field,
        productId: c.productId,
        itemName: c.itemName,
        fromValue: c.from,
        toValue: c.to,
      })),
    );
  }

  // an order's edits, oldest first, each save with its changes
  async listFor(q: Pick<Tx, "select">, order: OrderRef): Promise<OrderEditModel[]> {
    const rows = await q
      .select()
      .from(orderEditsTable)
      .where(order.kind === "purchase" ? eq(orderEditsTable.purchaseOrderId, order.id) : eq(orderEditsTable.saleOrderId, order.id))
      .orderBy(asc(orderEditsTable.createdAt), asc(orderEditsTable.id));
    // each product the edits name, listed or deleted: its category, sub-category, brand and name, pack size and GST %
    const ids = [...new Set(rows.flatMap((r) => (r.productId ? [r.productId] : [])))];
    const found = ids.length
      ? await q
          .select({
            id: sql<string>`coalesce(${productsTable.id}, ${deletedProductsTable.id})`,
            brand: anyProduct.brand,
            name: anyProduct.name,
            packSize: anyProduct.packSize,
            packCount: anyProduct.packCount,
            packSizeCode: anyProduct.packSizeCode,
            category: anyProduct.categoryName,
            subCategory: sql<string | null>`coalesce(${subCategoriesTable.name}, ${deletedProductsTable.subCategoryName})`,
            gst: productPricesTable.gstPercent,
          })
          .from(deletedProductsTable)
          .fullJoin(productsTable, eq(productsTable.id, deletedProductsTable.id))
          .leftJoin(categoriesTable, eq(categoriesTable.id, productsTable.categoryId))
          .leftJoin(subCategoriesTable, eq(subCategoriesTable.id, productsTable.subCategoryId))
          .leftJoin(productPricesTable, eq(productPricesTable.productId, productsTable.id))
          .where(sql`coalesce(${productsTable.id}, ${deletedProductsTable.id}) in ${ids}`)
      : [];
    const items = new Map(
      found.map((p) => [
        p.id,
        {
          category: p.category ?? "",
          subCategory: p.subCategory ?? "",
          title: [p.brand, p.name].filter(Boolean).join(" "),
          packSize: p.packSize,
          packSizeCode: p.packSizeCode,
          packCount: p.packCount,
          gstRate: p.gst === null ? null : Number(p.gst),
        },
      ]),
    );
    const saves = new Map<string, OrderEditModel>();
    for (const r of rows) {
      const save = saves.get(r.editId) ?? { editId: r.editId, at: r.createdAt, byName: r.editedByName, changes: [] };
      const item = r.productId ? (items.get(r.productId) ?? null) : null;
      save.changes.push({ field: r.field, productId: r.productId, itemName: r.itemName, item, from: r.fromValue, to: r.toValue });
      saves.set(r.editId, save);
    }
    return [...saves.values()];
  }
}
