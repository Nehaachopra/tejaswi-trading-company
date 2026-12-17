import { deletedProductsTable } from "@repo/database/schema";
import { inArray } from "@repo/database";

import type { Tx } from "../stock/engine";
import type { ProductGroupModel } from "./model";

// those of these pack sizes since deleted, each a product of its own as the product list gives one (no stock, no
// price), so an old bill being edited still shows its items
export async function deletedGroupsIn(q: Tx, productIds: string[]): Promise<ProductGroupModel[]> {
  if (productIds.length === 0) return [];
  const rows = await q.select().from(deletedProductsTable).where(inArray(deletedProductsTable.id, productIds));
  return rows.map((p) => ({
    key: p.id,
    categoryId: p.categoryId,
    categoryName: p.categoryName,
    subCategoryId: p.subCategoryId,
    subCategoryName: p.subCategoryName,
    brand: p.brand,
    name: p.name,
    hsn4Digit: p.hsn4Digit,
    imageUrl: p.imageUrl,
    packs: [
      {
        productId: p.id,
        packSizeCode: p.packSizeCode,
        packSize: p.packSize,
        packCount: p.packCount,
        hsn8Digit: p.hsn8Digit,
        quantity: 0,
        reservedQuantity: 0,
        unreservedQuantity: 0,
        sizeFree: 0,
        quantitySold: p.quantitySold,
        priceAfterGst: null,
        priceBeforeGst: null,
        gstPercent: null,
        weightedAverageCost: null,
        imageUrl: p.imageUrl,
        isActive: false,
      },
    ],
  }));
}
