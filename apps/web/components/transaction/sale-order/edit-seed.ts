import { packLabel, titleCase } from "~/lib/format";

import type { ProductGroup } from "../../product/products/product-tile";
import type { OrderDoc } from "../order/doc-data";
import { packKey } from "./catalog";

// a row already on the order, in Edit: its picks can't change (only its price and how many are still to go out). Kept
// with it: the row's id, its product (none for any brand), its GST % as when ordered, what it holds back from stock, and
// its names as the order reads them
export type FixedRow = {
  lineId: string;
  productId: string | null;
  gstRate: number;
  held: number;
  // how many had gone out and were still to go out when Edit opened, and how many went out since (a sale saved
  // meanwhile, shown live)
  moved: number;
  left: number;
  gone: number;
  // what the row stands for, to tell two rows of one pack size apart
  sameKey: string;
  names: { category: string; sub: string; brand: string; pack: string };
};

// Edit sale order's starting point: which order, and its rows still waiting for something (a row that has all gone
// out isn't shown), each with how many are still to go out and its price with GST
export type SaleOrderEditSeed = { id: string; lines: OrderDoc["order"]["lines"] };

const round2 = (v: number) => Math.round(v * 100) / 100;

// the order's rows as the form holds them: picks found in the products where they still are, the price with GST from
// the rate before GST, and how many are still to go out
export function seedRows(seed: SaleOrderEditSeed, products: ProductGroup[]) {
  return seed.lines
    .filter((l) => l.quantity - l.moved > 0)
    .map((l) => {
      const found = l.productId
        ? products.flatMap((g) => g.packs.filter((p) => p.productId === l.productId).map((p) => ({ g, p })))[0]
        : undefined;
      const pack = packKey(l);
      const categoryId = found?.g.categoryId ?? products.find((g) => g.subCategoryId === l.subCategoryId)?.categoryId ?? null;
      const fixed: FixedRow = {
        lineId: l.id,
        productId: l.productId,
        gstRate: l.gstRate,
        held: l.held ?? 0,
        moved: l.moved,
        left: l.quantity - l.moved,
        gone: 0,
        sameKey: l.productId ? `p:${l.productId}` : `${l.subCategoryId}|any|${pack}`,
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
        subCategoryId: found?.g.subCategoryId ?? l.subCategoryId,
        groupKey: found?.g.key ?? null,
        pack,
        priceGst: l.rateBeforeGst === null ? "" : String(round2(l.rateBeforeGst * (1 + l.gstRate / 100))),
        priceTyped: true,
        quantity: String(l.quantity - l.moved),
        fixed,
      };
    });
}
