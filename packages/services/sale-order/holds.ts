import { and, eq, isNull } from "@repo/database";
import { productsTable, saleOrderProductsTable, saleOrdersTable, saleProductsTable, salesTable } from "@repo/database/schema";

import type { Tx } from "../stock/engine";
import { lockedFreeBySize, sizeKey } from "../stock/sizes";

// What an order's rows naming no brand hold back from stock: kept on the row, held from its sub-category and pack size
// (see stock/sizes.ts). A dispatch takes from it whichever brand goes

// an order's holds while a sale on it is saved: each part taken as it's worked out, then the rows written (before the
// stock moves, which checks what the orders still hold)
export class OpenHolds {
  private rows = new Map<string, { id: string; was: number; held: number }>();

  async load(tx: Tx, orderId: string) {
    const rows = await tx
      .select()
      .from(saleOrderProductsTable)
      .where(and(eq(saleOrderProductsTable.saleOrderId, orderId), isNull(saleOrderProductsTable.productId)));
    for (const r of rows) this.rows.set(sizeKey(r), { id: r.id, was: r.heldQuantity, held: r.heldQuantity });
  }

  // how many of these packs of a size come out of what the order holds
  take(size: string, quantity: number) {
    const row = this.rows.get(size);
    const n = Math.min(Math.max(0, quantity), row?.held ?? 0);
    if (row) row.held -= n;
    return n;
  }

  async save(tx: Tx) {
    for (const r of this.rows.values())
      if (r.held !== r.was) await tx.update(saleOrderProductsTable).set({ heldQuantity: r.held }).where(eq(saleOrderProductsTable.id, r.id));
  }
}

// how many each row holds: what's free, up to what it still waits for (the rest is short). A row naming a product: that
// product's free packs; every row: its size's, less what the rows before it hold. `free`: the product's own (none for a
// row naming no brand)
export async function holdsFor(tx: Tx, rows: { subCategoryId: string | null; size: string | null; waits: number; free: number | null }[]) {
  const room = await lockedFreeBySize(tx, rows.flatMap((r) => (r.subCategoryId ? [r.subCategoryId] : [])));
  return rows.map((r) => {
    if (!r.size) return 0;
    const held = Math.max(0, Math.min(r.waits, room.get(r.size) ?? 0, r.free ?? Infinity));
    room.set(r.size, (room.get(r.size) ?? 0) - held);
    return held;
  });
}

// a dispatch cancelled: what came back is held again for the order's rows naming no brand, up to what each now waits for
// beyond what it holds (its dispatched counts already worked out without the sale)
export async function holdOpenAgain(tx: Tx, orderId: string, transactionId: string) {
  const [order] = await tx.select({ status: saleOrdersTable.status }).from(saleOrdersTable).where(eq(saleOrdersTable.id, orderId));
  if (!order || order.status === "cancelled") return;
  const back = await tx
    .select({
      subCategoryId: productsTable.subCategoryId,
      packSize: productsTable.packSize,
      packSizeCode: productsTable.packSizeCode,
      packCount: productsTable.packCount,
      quantity: saleProductsTable.quantity,
    })
    .from(saleProductsTable)
    .innerJoin(salesTable, eq(salesTable.id, saleProductsTable.saleId))
    .innerJoin(productsTable, eq(productsTable.id, saleProductsTable.productId))
    .where(eq(salesTable.transactionId, transactionId));
  const rows = await tx
    .select()
    .from(saleOrderProductsTable)
    .where(and(eq(saleOrderProductsTable.saleOrderId, orderId), isNull(saleOrderProductsTable.productId)));
  const room = await lockedFreeBySize(tx, rows.map((r) => r.subCategoryId!));
  for (const r of rows) {
    const came = back.filter((b) => sizeKey(b) === sizeKey(r)).reduce((a, b) => a + b.quantity, 0);
    const again = Math.min(came, r.quantityOrdered - r.dispatchedQuantity - r.heldQuantity, room.get(sizeKey(r)) ?? 0);
    if (again > 0) await tx.update(saleOrderProductsTable).set({ heldQuantity: r.heldQuantity + again }).where(eq(saleOrderProductsTable.id, r.id));
  }
}
