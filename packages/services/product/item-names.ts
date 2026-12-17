import { eq, sql } from "@repo/database";
import { categoriesTable, deletedProductsTable, productPricesTable, productsTable, subCategoriesTable } from "@repo/database/schema";

import type { Tx } from "../stock/engine";
import { anyProduct } from "./any-product";
import type { ItemNamesModel } from "./item-names-model";

// these products' names, by id
export async function itemNamesIn(q: Pick<Tx, "select">, productIds: string[]): Promise<Map<string, ItemNamesModel>> {
  const ids = [...new Set(productIds)];
  if (ids.length === 0) return new Map();
  const found = await q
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
    .where(sql`coalesce(${productsTable.id}, ${deletedProductsTable.id}) in ${ids}`);
  return new Map(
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
}
