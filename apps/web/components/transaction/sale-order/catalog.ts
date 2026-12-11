import { packLabel, titleCase } from "~/lib/format";
import { isNewName, newName } from "~/providers/categories";

import { type Pack, type ProductGroup, productTitle } from "../../product/products/product-tile";

// a product added on a purchase order's row (kept in the form until the order is saved): its pack size's id
export const DRAFT = "draft:";
export const isDraft = (productId: string | null | undefined) => !!productId?.startsWith(DRAFT);

// a product added on a purchase order's row (kept in the form, made only when the order is saved). A new category or
// sub-category is its `new:<name>` id; names as saved (lower case)
export type DraftProduct = {
  categoryId: string;
  categoryName: string;
  subCategoryId: string;
  subCategoryName: string;
  brand: string;
  name: string | null;
  packSizeCode: Pack["packSizeCode"];
  packSize: number;
  packCount: number;
  gstPercent: number;
};

// a brand added on a purchase order's row, before its pack size is added: picked as `newbrand:<brand>` (lower case)
export const NEW_BRAND = "newbrand:";
export const isNewBrand = (key: string | null | undefined) => !!key?.startsWith(NEW_BRAND);

// a pick added on the row (a new category, sub-category or brand) among the dropdown's choices, so it shows picked
export const withPicked = (list: { id: string | null; name: string }[], id: string | null, name: string) =>
  id !== null && (isNewName(id) || isNewBrand(id)) && !list.some((o) => o.id === id) ? [...list, { id, name }] : list;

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

// which order the rows are for: a sale order's or a purchase order's
export type OrderKind = "sale" | "purchase";

// a pack size that can go on the order: active with a GST %; a sale order's also with a selling price
const orderable = (kind: OrderKind) => (p: Pack) => p.isActive && p.gstPercent != null && (kind === "purchase" || p.priceAfterGst != null);

// the catalogue as the rows' dropdowns read it: only products with a pack size that can go on the order. `lastPrices`
// (a purchase order's): what one pack of each product last came in at, with GST
export function useCatalog(products: ProductGroup[], kind: OrderKind = "sale", lastPrices: { productId: string; priceAfterGst: number }[] = []) {
  const groups = products
    .map((g) => ({ ...g, packs: g.packs.filter(orderable(kind)) }))
    .filter((g) => g.packs.length > 0);
  const lastPrice = new Map(lastPrices.map((p) => [p.productId, p.priceAfterGst]));

  // each dropdown's options, narrowed by the picks above it
  const unique = <T extends { id: string }>(list: T[]) => [...new Map(list.map((x) => [x.id, x])).values()];
  const categories = unique(groups.map((g) => ({ id: g.categoryId, name: titleCase(g.categoryName) })));
  const subCategories = (categoryId: string | null) =>
    unique(groups.filter((g) => g.categoryId === categoryId).map((g) => ({ id: g.subCategoryId, name: titleCase(g.subCategoryName) })));
  const brands = (subCategoryId: string | null) =>
    groups.filter((g) => g.subCategoryId === subCategoryId).map((g) => ({ id: g.key, name: titleCase(productTitle(g)) }));
  // the pack sizes of the brand picked, or (any brand) of every brand in the sub-category (not one added on the order:
  // any brand needs one already there)
  const ofPick = (pick: RowPick) =>
    groups
      .filter((g) => g.subCategoryId === pick.subCategoryId && (pick.groupKey === null || g.key === pick.groupKey))
      .map((g) => ({ ...g, packs: pick.groupKey === null ? g.packs.filter((p) => !isDraft(p.productId)) : g.packs }));
  const packs = (pick: RowPick) =>
    unique(
      ofPick(pick)
        .flatMap((g) => g.packs)
        .sort((a, b) => a.packSize - b.packSize)
        .map((p) => ({ id: packKey(p), name: packLabel(p.packSize, p.packSizeCode, p.packCount) })),
    );

  // the pack sizes the row stands for: the brand's one, or every brand's of that size (any brand)
  const matching = (pick: RowPick) =>
    pick.subCategoryId && pick.pack
      ? ofPick(pick)
          .flatMap((g) => g.packs.filter((p) => packKey(p) === pick.pack).map((p) => ({ group: g, pack: p })))
      : [];

  // the products the row stands for: the brand's one, or every brand's with that pack size (any brand)
  const productIds = (pick: RowPick) => matching(pick).map((f) => f.pack.productId);

  // what the row's Current shows: the price with GST (a sale order's: the selling price; a purchase order's: what a pack
  // last came in at, none before its first purchase), one or lowest to highest across brands, and how many are free
  // (the brand's, or every brand's together), and the GST % (null when brands differ)
  function current(pick: RowPick) {
    const found = matching(pick);
    if (found.length === 0) return null;
    const known = found.map((f) => (kind === "sale" ? f.pack.priceAfterGst : (lastPrice.get(f.pack.productId) ?? null))).filter((v): v is number => v != null);

    const gsts = new Set(found.map((f) => f.pack.gstPercent!));
    return {
      // (none: no price known yet)
      low: known.length ? Math.min(...known) : null,
      high: known.length ? Math.max(...known) : null,
      free: found.reduce((a, f) => a + f.pack.unreservedQuantity, 0),
      gst: gsts.size === 1 ? [...gsts][0]! : null,
      // the product, when a brand is picked
      productId: pick.groupKey ? (found[0]?.pack.productId ?? null) : null,
      // what a pack of it costs us before GST, when a brand is picked (none: no cost yet)
      cost: pick.groupKey ? (found[0]?.pack.weightedAverageCost ?? null) : null,
    };
  }

  // (one added on the row, not on a product yet: its own name)
  const categoryName = (id: string | null) =>
    id && isNewName(id) && !categories.some((c) => c.id === id) ? titleCase(newName(id)) : (categories.find((c) => c.id === id)?.name ?? "");
  const subCategoryName = (categoryId: string | null, id: string | null) =>
    id && isNewName(id) && !subCategories(categoryId).some((c) => c.id === id)
      ? titleCase(newName(id))
      : (subCategories(categoryId).find((c) => c.id === id)?.name ?? "");
  const brandName = (subCategoryId: string | null, key: string | null) =>
    isNewBrand(key) ? titleCase(key!.slice(NEW_BRAND.length)) : (brands(subCategoryId).find((b) => b.id === key)?.name ?? "");

  return { empty: groups.length === 0, categories, subCategories, brands, packs, productIds, current, categoryName, subCategoryName, brandName };
}

export type Catalog = ReturnType<typeof useCatalog>;
