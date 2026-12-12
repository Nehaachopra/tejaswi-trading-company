import { and, eq, isNull, notExists, or, sql } from "@repo/database";
import { categoriesTable, productPricesTable, productsTable, purchaseOrderProductsTable, subCategoriesTable } from "@repo/database/schema";

import type { Tx } from "../stock/engine";

type Code = "KGS" | "LTR" | "BOX" | "PCS";
type Size = { packSize: number; packSizeCode: Code; packCount: number };

// where an order's item goes: its category and sub-category as saved (inactive ones too), each null while it's only a
// name on the order. By id when there is one, else by name (any capitals)
export async function placeIn(
  tx: Pick<Tx, "select">,
  item: { categoryId: string | null; categoryName: string | null; subCategoryId: string | null; subCategoryName: string | null },
) {
  const subs = tx
    .select({ sub: subCategoriesTable, category: categoriesTable })
    .from(subCategoriesTable)
    .innerJoin(categoriesTable, eq(categoriesTable.id, subCategoriesTable.categoryId));
  if (item.subCategoryId) {
    const [row] = await subs.where(eq(subCategoriesTable.id, item.subCategoryId));
    if (row) return row;
  }
  const byId = item.categoryId ? await tx.select().from(categoriesTable).where(eq(categoriesTable.id, item.categoryId)) : [];
  const byName = byId[0] || !item.categoryName ? [] : await tx.select().from(categoriesTable).where(sql`lower(${categoriesTable.name}) = lower(${item.categoryName})`);
  const category = byId[0] ?? byName[0] ?? null;
  if (!category || !item.subCategoryName) return { category, sub: null };
  const [sub] = await tx
    .select()
    .from(subCategoriesTable)
    .where(and(eq(subCategoriesTable.categoryId, category.id), sql`lower(${subCategoriesTable.name}) = lower(${item.subCategoryName})`));
  return { category, sub: sub ?? null };
}

// the GST % an item is kept with: the highest of its sub-category's active pack sizes of that size, 0 when there's none
// yet (the purchase uses the one of the product that comes)
export async function gstOf(tx: Pick<Tx, "select">, subCategoryId: string | null, size: Size) {
  if (!subCategoryId) return 0;
  const rows = await tx
    .select({ gst: productPricesTable.gstPercent })
    .from(productsTable)
    .innerJoin(productPricesTable, eq(productPricesTable.productId, productsTable.id))
    .where(
      and(
        eq(productsTable.subCategoryId, subCategoryId),
        eq(productsTable.packSize, size.packSize),
        eq(productsTable.packSizeCode, size.packSizeCode),
        eq(productsTable.packCount, size.packCount),
        eq(productsTable.isActive, true),
        isNull(productsTable.deletedAt),
      ),
    );
  return Math.max(0, ...rows.map((r) => Number(r.gst ?? 0)));
}

// a category (and its sub-category) just made or switched back on: every order's item waiting under those names is now
// theirs, so each of those orders can be filled by its products
export async function linkWaiting(tx: Pick<Tx, "update" | "select">, category: { id: string; name: string }, sub?: { id: string; name: string }) {
  const only = and(isNull(purchaseOrderProductsTable.productId), isNull(purchaseOrderProductsTable.subCategoryId));
  // (one whose category was deleted since counts as a name again)
  const noCategory = or(
    isNull(purchaseOrderProductsTable.categoryId),
    notExists(tx.select({ id: categoriesTable.id }).from(categoriesTable).where(eq(categoriesTable.id, purchaseOrderProductsTable.categoryId))),
  );
  await tx
    .update(purchaseOrderProductsTable)
    .set({ categoryId: category.id })
    .where(and(only, noCategory, sql`lower(${purchaseOrderProductsTable.categoryName}) = lower(${category.name})`));
  if (!sub) return;
  await tx
    .update(purchaseOrderProductsTable)
    .set({ subCategoryId: sub.id })
    .where(and(only, eq(purchaseOrderProductsTable.categoryId, category.id), sql`lower(${purchaseOrderProductsTable.subCategoryName}) = lower(${sub.name})`));
}
