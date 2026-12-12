import { and, asc, db, eq, gt, inArray, isNull, sql } from "@repo/database";
import { productsTable, saleOrderProductsTable, subCategoriesTable } from "@repo/database/schema";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

// A sale order names no brand: what it holds back is held from its sub-category and pack size, every brand together (kept
// on the order's row), never from one product. So any brand of that size can be sold until only what the orders hold is
// left. What a row naming a product holds (an older order's) is already out of that product's unreserved quantity

type Size = { subCategoryId: string | null; packSize: number | null; packSizeCode: string | null; packCount: number | null };

// a sub-category and pack size, as a key
export const sizeKey = (s: Size) => `${s.subCategoryId}|${s.packSize}|${s.packSizeCode}|${s.packCount}`;

// how many of each sub-category and pack size are free: every active brand's unreserved stock together, less what orders
// naming no brand hold. Below 0 when stock went another way (a count's loss, a brand made inactive): none to sell
export async function freeBySize(q: Pick<Tx, "select">, subCategoryIds?: string[]) {
  const stock = await q
    .select({
      subCategoryId: productsTable.subCategoryId,
      packSize: productsTable.packSize,
      packSizeCode: productsTable.packSizeCode,
      packCount: productsTable.packCount,
      n: sql<number>`sum(${productsTable.unreservedQuantity})`.mapWith(Number),
    })
    .from(productsTable)
    .where(
      and(
        eq(productsTable.isActive, true),
        isNull(productsTable.deletedAt),
        subCategoryIds ? inArray(productsTable.subCategoryId, subCategoryIds) : undefined,
      ),
    )
    .groupBy(productsTable.subCategoryId, productsTable.packSize, productsTable.packSizeCode, productsTable.packCount);
  const held = await q
    .select({
      subCategoryId: saleOrderProductsTable.subCategoryId,
      packSize: saleOrderProductsTable.packSize,
      packSizeCode: saleOrderProductsTable.packSizeCode,
      packCount: saleOrderProductsTable.packCount,
      n: sql<number>`sum(${saleOrderProductsTable.heldQuantity})`.mapWith(Number),
    })
    .from(saleOrderProductsTable)
    .where(
      and(
        isNull(saleOrderProductsTable.productId),
        gt(saleOrderProductsTable.heldQuantity, 0),
        subCategoryIds ? inArray(saleOrderProductsTable.subCategoryId, subCategoryIds) : undefined,
      ),
    )
    .groupBy(
      saleOrderProductsTable.subCategoryId,
      saleOrderProductsTable.packSize,
      saleOrderProductsTable.packSizeCode,
      saleOrderProductsTable.packCount,
    );
  const free = new Map<string, number>();
  for (const s of stock) free.set(sizeKey(s), s.n);
  for (const h of held) free.set(sizeKey(h), (free.get(sizeKey(h)) ?? 0) - h.n);
  return free;
}

// the same inside a save, its sub-categories locked first (after any products, in id order): two sales of two brands, or a
// sale and an order, at the same moment queue up, so the last bags are never given twice
export async function lockedFreeBySize(tx: Tx, subCategoryIds: string[]) {
  const ids = [...new Set(subCategoryIds)].sort();
  if (ids.length === 0) return new Map<string, number>();
  await tx
    .select({ id: subCategoriesTable.id })
    .from(subCategoriesTable)
    .where(inArray(subCategoriesTable.id, ids))
    .orderBy(asc(subCategoriesTable.id))
    .for("no key update");
  return freeBySize(tx, ids);
}
