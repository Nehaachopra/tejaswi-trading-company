import { packLabel, titleCase } from "~/lib/format";

import type { ProductGroup } from "../../product/products/product-tile";
import type { OrderDoc } from "../order/doc-data";
import { packKey } from "./catalog";

// a row already on the order, in Edit: its picks can't change (only how many are still to go out, or come in). Kept
// with it: the row's id, its product (only an older order's that named one), what it holds back from stock, and its names
// as the order reads them
export type FixedRow = {
  lineId: string;
  productId: string | null;
  held: number;
  names: { category: string; sub: string; brand: string; pack: string };
};

// Edit sale order's starting point: which order, its rows still waiting for something (a row that has all gone
// out isn't shown), each with how many are still to go out, and the edits saved on it so far
export type SaleOrderEditSeed = { id: string; lines: OrderDoc["order"]["lines"]; edits?: OrderDoc["order"]["edits"] };

// the order's rows as the form holds them: picks found in the products where they still are, and how many are still
// to go out
export function seedRows(seed: SaleOrderEditSeed, products: ProductGroup[]) {
  return seed.lines
    .filter((l) => l.quantity - l.moved > 0)
    .map((l) => {
      const found = l.productId
        ? products.flatMap((g) => g.packs.filter((p) => p.productId === l.productId).map((p) => ({ g, p })))[0]
        : undefined;
      const pack = packKey(l);
      // (a product not listed any more: its sub-category by name)
      const subCategoryId =
        found?.g.subCategoryId ??
        l.subCategoryId ??
        products.find(
          (g) =>
            titleCase(g.subCategoryName) === titleCase(l.subCategory) &&
            titleCase(g.categoryName) === titleCase(l.category),
        )?.subCategoryId ??
        null;
      const categoryId = found?.g.categoryId ?? products.find((g) => g.subCategoryId === subCategoryId)?.categoryId ?? null;
      const fixed: FixedRow = {
        lineId: l.id,
        productId: l.productId,
        held: l.held ?? 0,
        names: {
          category: titleCase(l.category),
          sub: titleCase(l.subCategory),
          brand: l.productId ? titleCase(l.title) : "",
          pack: packLabel(l.packSize, l.packSizeCode, l.packCount),
        },
      };
      return {
        key: l.id,
        categoryId,
        subCategoryId,
        groupKey: found?.g.key ?? null,
        pack,
        quantity: String(l.quantity - l.moved),
        fixed,
      };
    });
}
