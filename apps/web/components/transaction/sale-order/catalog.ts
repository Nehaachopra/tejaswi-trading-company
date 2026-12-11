import { packLabel, titleCase } from "~/lib/format";

import { type Pack, type ProductGroup, productTitle } from "../../product/products/product-tile";

// a pack size as a key: its size, unit and how many in it ("25|KGS|1")
export const packKey = (p: Pick<Pack, "packSize" | "packSizeCode" | "packCount">) => `${p.packSize}|${p.packSizeCode}|${p.packCount}`;

// a pack key back to its parts
export function packParts(key: string) {
  const [size, code, count] = key.split("|");
  return { packSize: Number(size), packSizeCode: code as Pack["packSizeCode"], packCount: Number(count) };
}

export const packKeyLabel = (key: string) => {
  const p = packParts(key);
  return packLabel(p.packSize, p.packSizeCode, p.packCount);
};

// one row as picked: the category, sub-category, brand (a product: brand and name; none = any brand) and pack size
export type RowPick = { categoryId: string | null; subCategoryId: string | null; groupKey: string | null; pack: string | null };

// a pack size that can go on a sale order: active, with a selling price and a GST %
const sellable = (p: Pack) => p.isActive && p.priceAfterGst != null && p.gstPercent != null;

// the catalogue as the rows' dropdowns read it: only products with a pack size that can be sold
export function useCatalog(products: ProductGroup[]) {
  const groups = products
    .map((g) => ({ ...g, packs: g.packs.filter(sellable) }))
    .filter((g) => g.packs.length > 0);

  // each dropdown's options, narrowed by the picks above it
  const unique = <T extends { id: string }>(list: T[]) => [...new Map(list.map((x) => [x.id, x])).values()];
  const categories = unique(groups.map((g) => ({ id: g.categoryId, name: titleCase(g.categoryName) })));
  const subCategories = (categoryId: string | null) =>
    unique(groups.filter((g) => g.categoryId === categoryId).map((g) => ({ id: g.subCategoryId, name: titleCase(g.subCategoryName) })));
  const brands = (subCategoryId: string | null) =>
    groups.filter((g) => g.subCategoryId === subCategoryId).map((g) => ({ id: g.key, name: titleCase(productTitle(g)) }));
  // the pack sizes of the brand picked, or (any brand) of every brand in the sub-category
  const packs = (pick: RowPick) =>
    unique(
      groups
        .filter((g) => g.subCategoryId === pick.subCategoryId && (pick.groupKey === null || g.key === pick.groupKey))
        .flatMap((g) => g.packs)
        .sort((a, b) => a.packSize - b.packSize)
        .map((p) => ({ id: packKey(p), name: packLabel(p.packSize, p.packSizeCode, p.packCount) })),
    );

  // the pack sizes the row stands for: the brand's one, or every brand's of that size (any brand)
  const matching = (pick: RowPick) =>
    pick.subCategoryId && pick.pack
      ? groups
          .filter((g) => g.subCategoryId === pick.subCategoryId && (pick.groupKey === null || g.key === pick.groupKey))
          .flatMap((g) => g.packs.filter((p) => packKey(p) === pick.pack).map((p) => ({ group: g, pack: p })))
      : [];

  // what the row's Current shows: the price with GST (one, or lowest to highest across brands) and how many are free
  // (the brand's, or every brand's together), and the GST % (null when brands differ)
  function current(pick: RowPick) {
    const found = matching(pick);
    if (found.length === 0) return null;
    const prices = found.map((f) => f.pack.priceAfterGst!);
    const gsts = new Set(found.map((f) => f.pack.gstPercent!));
    return {
      low: Math.min(...prices),
      high: Math.max(...prices),
      free: found.reduce((a, f) => a + f.pack.unreservedQuantity, 0),
      gst: gsts.size === 1 ? [...gsts][0]! : null,
      // the product, when a brand is picked
      productId: pick.groupKey ? (found[0]?.pack.productId ?? null) : null,
      // what a pack of it costs us before GST, when a brand is picked (none: no cost yet)
      cost: pick.groupKey ? (found[0]?.pack.weightedAverageCost ?? null) : null,
    };
  }

  const categoryName = (id: string | null) => categories.find((c) => c.id === id)?.name ?? "";
  const subCategoryName = (categoryId: string | null, id: string | null) => subCategories(categoryId).find((c) => c.id === id)?.name ?? "";
  const brandName = (subCategoryId: string | null, key: string | null) => brands(subCategoryId).find((b) => b.id === key)?.name ?? "";

  return { empty: groups.length === 0, categories, subCategories, brands, packs, current, categoryName, subCategoryName, brandName };
}

export type Catalog = ReturnType<typeof useCatalog>;
