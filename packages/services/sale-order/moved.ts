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

import { progressOf } from "../order-shared/progress";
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
