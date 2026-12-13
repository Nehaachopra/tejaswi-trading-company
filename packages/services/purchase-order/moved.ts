import { and, eq, sql } from "@repo/database";
import {
  deletedProductsTable,
  productsTable,
  purchaseOrderProductsTable,
  purchaseProductsTable,
  purchasesTable,
  subCategoriesTable,
  transactionsTable,
} from "@repo/database/schema";

import { progressOf } from "../order-shared/progress";
import type { Tx } from "../stock/engine";

type Code = "KGS" | "LTR" | "BOX" | "PCS";

// a purchase order's lines, each with how many have come on it, counted as a sale order's dispatches are: a named
// product's line counts every one of that product its purchases brought; an open line (no brand) counts what they
// brought of any product of its sub-category and pack size beyond what a named line of that product took
export async function purchaseOrderProgress(tx: Pick<Tx, "select">, orderId: string) {
  const lines = await tx
    .select({
      id: purchaseOrderProductsTable.id,
      productId: purchaseOrderProductsTable.productId,
      subCategoryId: purchaseOrderProductsTable.subCategoryId,
      subCategoryName: purchaseOrderProductsTable.subCategoryName,
      packSize: purchaseOrderProductsTable.packSize,
      packSizeCode: purchaseOrderProductsTable.packSizeCode,
      packCount: purchaseOrderProductsTable.packCount,
      quantity: purchaseOrderProductsTable.quantityOrdered,
    })
    .from(purchaseOrderProductsTable)
    .where(eq(purchaseOrderProductsTable.purchaseOrderId, orderId));

  // what the order's standing purchases brought, each product with its sub-category (by id while it's listed, by name
  // once deleted) and pack size
  const came = await tx
    .select({
      productId: purchaseProductsTable.productId,
      quantity: purchaseProductsTable.quantity,
      subCategoryId: productsTable.subCategoryId,
      subCategoryName: sql<string | null>`coalesce(${subCategoriesTable.name}, ${deletedProductsTable.subCategoryName})`,
      packSize: sql<number>`coalesce(${productsTable.packSize}, ${deletedProductsTable.packSize})`.mapWith(Number),
      packCount: sql<number>`coalesce(${productsTable.packCount}, ${deletedProductsTable.packCount})`.mapWith(Number),
      packSizeCode: sql<Code>`coalesce(${productsTable.packSizeCode}, ${deletedProductsTable.packSizeCode})`,
    })
    .from(purchaseProductsTable)
    .innerJoin(purchasesTable, eq(purchasesTable.id, purchaseProductsTable.purchaseId))
    .innerJoin(transactionsTable, eq(transactionsTable.id, purchasesTable.transactionId))
    .leftJoin(productsTable, eq(productsTable.id, purchaseProductsTable.productId))
    .leftJoin(subCategoriesTable, eq(subCategoriesTable.id, productsTable.subCategoryId))
    .leftJoin(deletedProductsTable, eq(deletedProductsTable.id, purchaseProductsTable.productId))
    .where(and(eq(purchasesTable.orderId, orderId), eq(transactionsTable.status, "active")));

  return progressOf(lines, came);
}

// each row's received count worked out from the order's standing purchases and kept on the row: called in the same
// save as every purchase on the order and its cancel (after the purchase's own change), so reads never count again
export async function syncPurchaseOrderReceived(tx: Tx, orderId: string) {
  const lines = await purchaseOrderProgress(tx, orderId);
  for (const l of lines)
    await tx.update(purchaseOrderProductsTable).set({ receivedQuantity: l.went }).where(eq(purchaseOrderProductsTable.id, l.id));
  return lines;
}
