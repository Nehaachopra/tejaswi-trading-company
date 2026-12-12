import { and, eq, sql } from "@repo/database";
import {
  deletedProductsTable,
  productsTable,
  saleOrderProductsTable,
  saleProductsTable,
  salesTable,
  subCategoriesTable,
  transactionsTable,
} from "@repo/database/schema";

import type { Tx } from "../stock/engine";

type Code = "KGS" | "LTR" | "BOX" | "PCS";

// how many of each item have gone out on a sale order, from its sales that still stand (a cancelled one doesn't count)
export async function saleOrderDelivered(tx: Tx, orderId: string) {
  const rows = await tx
    .select({ productId: saleProductsTable.productId, quantity: saleProductsTable.quantity })
    .from(saleProductsTable)
    .innerJoin(salesTable, eq(salesTable.id, saleProductsTable.saleId))
    .innerJoin(transactionsTable, eq(transactionsTable.id, salesTable.transactionId))
    .where(and(eq(salesTable.orderId, orderId), eq(transactionsTable.status, "active")));
  const out = new Map<string, number>();
  for (const r of rows) out.set(r.productId, (out.get(r.productId) ?? 0) + r.quantity);
  return out;
}

// the pack size an open line names, as a key: the sub-category and the whole pack size
const openKey = (subCategory: string, size: number, code: Code, count: number) => `${subCategory}|${size}|${code}|${count}`;

// a sale order's lines, each with how many have gone out on it. A named product's line counts every one of that product
// its sales carried; an open line (no brand) counts what they carried of any product of its sub-category and pack size
// beyond what a named line of that product took
export async function saleOrderProgress(tx: Pick<Tx, "select">, orderId: string) {
  const lines = await tx
    .select({
      id: saleOrderProductsTable.id,
      productId: saleOrderProductsTable.productId,
      subCategoryId: saleOrderProductsTable.subCategoryId,
      subCategoryName: saleOrderProductsTable.subCategoryName,
      packSize: saleOrderProductsTable.packSize,
      packSizeCode: saleOrderProductsTable.packSizeCode,
      packCount: saleOrderProductsTable.packCount,
      quantity: saleOrderProductsTable.quantityOrdered,
    })
    .from(saleOrderProductsTable)
    .where(eq(saleOrderProductsTable.saleOrderId, orderId));

  // what the order's standing sales carried, each product with its sub-category (by id while it's listed, by name once
  // deleted) and pack size
  const sold = await tx
    .select({
      productId: saleProductsTable.productId,
      quantity: saleProductsTable.quantity,
      subCategoryId: productsTable.subCategoryId,
      subCategoryName: sql<string | null>`coalesce(${subCategoriesTable.name}, ${deletedProductsTable.subCategoryName})`,
      packSize: sql<number>`coalesce(${productsTable.packSize}, ${deletedProductsTable.packSize})`.mapWith(Number),
      packCount: sql<number>`coalesce(${productsTable.packCount}, ${deletedProductsTable.packCount})`.mapWith(Number),
      packSizeCode: sql<Code>`coalesce(${productsTable.packSizeCode}, ${deletedProductsTable.packSizeCode})`,
    })
    .from(saleProductsTable)
    .innerJoin(salesTable, eq(salesTable.id, saleProductsTable.saleId))
    .innerJoin(transactionsTable, eq(transactionsTable.id, salesTable.transactionId))
    .leftJoin(productsTable, eq(productsTable.id, saleProductsTable.productId))
    .leftJoin(subCategoriesTable, eq(subCategoriesTable.id, productsTable.subCategoryId))
    .leftJoin(deletedProductsTable, eq(deletedProductsTable.id, saleProductsTable.productId))
    .where(and(eq(salesTable.orderId, orderId), eq(transactionsTable.status, "active")));

  return progressOf(lines, sold);
}

// an order's lines, each with how many have gone out (or come in) on it, from what its standing sales (or purchases)
// carried: a named product's line counts every one of that product; an open line (no brand) counts what was carried of
// any product of its sub-category and pack size beyond what a named line of that product took. Sale and purchase
// orders both count this way
export type ProgressLine = {
  id: string;
  productId: string | null;
  subCategoryId: string | null;
  subCategoryName: string | null;
  packSize: number | null;
  packSizeCode: Code | null;
  packCount: number | null;
  quantity: number;
};
export type Carried = {
  productId: string;
  quantity: number;
  subCategoryId: string | null;
  subCategoryName: string | null;
  packSize: number;
  packCount: number;
  packSizeCode: Code;
};
export function progressOf<L extends ProgressLine>(lines: L[], sold: Carried[]) {
  // each product's total, then what's left of it after its own named line
  const byProduct = new Map<string, (typeof sold)[number] & { quantity: number }>();
  for (const s of sold) {
    const had = byProduct.get(s.productId);
    byProduct.set(s.productId, { ...s, quantity: (had?.quantity ?? 0) + s.quantity });
  }
  const named = new Map(lines.filter((l) => l.productId).map((l) => [l.productId!, l.quantity]));
  const leftById = new Map<string, number>();
  const leftByName = new Map<string, number>();
  for (const p of byProduct.values()) {
    const left = Math.max(0, p.quantity - (named.get(p.productId) ?? 0));
    if (left === 0) continue;
    if (p.subCategoryId) {
      const k = openKey(p.subCategoryId, p.packSize, p.packSizeCode, p.packCount);
      leftById.set(k, (leftById.get(k) ?? 0) + left);
    } else if (p.subCategoryName) {
      const k = openKey(p.subCategoryName, p.packSize, p.packSizeCode, p.packCount);
      leftByName.set(k, (leftByName.get(k) ?? 0) + left);
    }
  }

  return lines.map((l) => {
    if (l.productId) return { ...l, went: byProduct.get(l.productId)?.quantity ?? 0 };
    const went =
      (leftById.get(openKey(l.subCategoryId!, l.packSize!, l.packSizeCode!, l.packCount!)) ?? 0) +
      (leftByName.get(openKey(l.subCategoryName!, l.packSize!, l.packSizeCode!, l.packCount!)) ?? 0);
    return { ...l, went };
  });
}

// each row's dispatched count worked out from the order's standing sales and kept on the row: called in the same save
// as every sale on the order, its edit and its cancel (after the sale's own change), so reads never count again
export async function syncSaleOrderDispatched(tx: Tx, orderId: string) {
  const lines = await saleOrderProgress(tx, orderId);
  for (const l of lines)
    await tx.update(saleOrderProductsTable).set({ dispatchedQuantity: l.went }).where(eq(saleOrderProductsTable.id, l.id));
  return lines;
}

// after a dispatch (or its edit): its rows' counts worked out, and whether every row has gone out in full (more than was
// ordered may go: the form asks first)
export async function saleOrderAllGone(tx: Tx, orderId: string) {
  const lines = await syncSaleOrderDispatched(tx, orderId);
  return lines.every((l) => l.went >= l.quantity);
}
