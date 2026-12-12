import type { RouterOutputs } from "@repo/trpc/client";
import { packLabel, titleCase } from "~/lib/format";
import { isNewName, newName, newNameId } from "~/providers/categories";

import { type Pack, type ProductGroup } from "../../product/products/product-tile";

// an item with no product yet, added on a purchase order's row or waited for by another pending order: its category and
// sub-category (one that's only a name so far is its `new:<name>` id; names as saved, lower case) and pack size
export type AddedItem = {
  categoryId: string;
  categoryName: string;
  subCategoryId: string;
  subCategoryName: string;
  packSizeCode: Pack["packSizeCode"];
  packSize: number;
  packCount: number;
};

// its pack size's id among the products
const ADDED = "added:";
const isAdded = (productId: string) => productId.startsWith(ADDED);

// a pack size as a key: its size, unit and how many in it ("25|KGS|1")
export const packKey = (p: Pick<Pack, "packSize" | "packSizeCode" | "packCount">) => `${p.packSize}|${p.packSizeCode}|${p.packCount}`;
// an item's key: its sub-category (under its category, while only a name) and pack size
const itemKey = (i: AddedItem) => `${i.categoryId}|${i.subCategoryId}|${packKey(i)}`;

// a pack key back to its parts
export function packParts(key: string) {
  const [size, code, count] = key.split("|");
  return { packSize: Number(size), packSizeCode: code as Pack["packSizeCode"], packCount: Number(count) };
}

export const packKeyLabel = (key: string) => {
  const p = packParts(key);
  return packLabel(p.packSize, p.packSizeCode, p.packCount);
};

// one row as picked: the category, sub-category and pack size; `groupKey` only on an older order's row that named a
// product (its brand)
export type RowPick = { categoryId: string | null; subCategoryId: string | null; groupKey: string | null; pack: string | null };

// which order the rows are for: a sale order's or a purchase order's
export type OrderKind = "sale" | "purchase";

// the items pending orders wait for, as the form adds them
export const waitingItems = (list: RouterOutputs["orders"]["purchase"]["waiting"]): AddedItem[] =>
  list.map((w) => ({
    ...w,
    categoryName: w.categoryName.toLowerCase(),
    subCategoryName: w.subCategoryName.toLowerCase(),
    categoryId: w.categoryId ?? newNameId(w.categoryName.toLowerCase()),
    subCategoryId: w.subCategoryId ?? newNameId(w.subCategoryName.toLowerCase()),
  }));

// a category's and sub-category's ids as they are now: one that was only a name when picked, and has been made since
// (another order's goods came), by its own id
export function savedIds<T extends { categoryId: string | null; subCategoryId: string | null }>(pick: T, products: ProductGroup[]): T {
  const named = (id: string | null, name: string) => id !== null && isNewName(id) && newName(id) === name.toLowerCase();
  const categoryId = products.find((g) => named(pick.categoryId, g.categoryName))?.categoryId ?? pick.categoryId;
  const subCategoryId =
    products.find((g) => g.categoryId === categoryId && named(pick.subCategoryId, g.subCategoryName))?.subCategoryId ?? pick.subCategoryId;
  return categoryId === pick.categoryId && subCategoryId === pick.subCategoryId ? pick : { ...pick, categoryId, subCategoryId };
}

// the products with the items that have none yet (a purchase order's), each a pack size of its own with no stock
export function withItems(products: ProductGroup[], items: AddedItem[]): ProductGroup[] {
  if (items.length === 0) return products;
  const each = new Map(items.map((i) => savedIds(i, products)).map((i) => [itemKey(i), i]));
  return [
    ...products,
    ...[...each].map(([key, i]): ProductGroup => {
      const { packSizeCode, packSize, packCount, ...at } = i;
      return {
        key: `${ADDED}${key}`,
        ...at,
        brand: "",
        name: null,
        hsn4Digit: null,
        imageUrl: null,
        packs: [
          {
            productId: `${ADDED}${key}`,
            packSizeCode,
            packSize,
            packCount,
            hsn8Digit: null,
            quantity: 0,
            reservedQuantity: 0,
            unreservedQuantity: 0,
            sizeFree: 0,
            quantitySold: 0,
            priceAfterGst: null,
            priceBeforeGst: null,
            gstPercent: null,
            weightedAverageCost: null,
            imageUrl: null,
            isActive: true,
          },
        ],
      };
    }),
  ];
}

// a pack size that can go on the order. A sale order's: active, with a GST % and a selling price. A purchase order's:
// any, inactive too (the order names no brand: which one, and whether it's made active, is settled when the goods come)
const orderable = (kind: OrderKind) => (p: Pack) => kind === "purchase" || (p.isActive && p.gstPercent != null && p.priceAfterGst != null);

// the products as seen when the form opened, with those that can be ordered only since (added, made active or given a
// price meanwhile) put in, so they join the dropdowns by themselves. Everything already seen keeps its figures; a new
// brand of a pack size already seen takes that size's free count as seen, so Available doesn't move either (Next brings
// every figure up to now)
export function withNewProducts(seen: ProductGroup[], live: ProductGroup[], kind: OrderKind): ProductGroup[] {
  const ok = orderable(kind);
  const had = new Set(seen.flatMap((g) => g.packs.filter(ok).map((p) => p.productId)));
  const added = live
    .map((g) => ({ ...g, packs: g.packs.filter((p) => ok(p) && !had.has(p.productId)) }))
    .filter((g) => g.packs.length > 0);
  if (added.length === 0) return seen;

  // each size's free count as seen
  const sizeFree = new Map(seen.flatMap((g) => g.packs.map((p) => [`${g.subCategoryId}|${packKey(p)}`, p.sizeFree] as const)));
  const ids = new Set(added.flatMap((g) => g.packs.map((p) => p.productId)));
  // (one seen before it could be ordered gives way to it as it is now)
  const out = seen.map((g) => ({ ...g, packs: g.packs.filter((p) => !ids.has(p.productId)) }));
  for (const g of added) {
    const packs = g.packs.map((p) => ({ ...p, sizeFree: sizeFree.get(`${g.subCategoryId}|${packKey(p)}`) ?? p.sizeFree }));
    const brand = out.find((x) => x.key === g.key);
    if (brand) brand.packs.push(...packs);
    else out.push({ ...g, packs });
  }
  // in the products page's order, so a new one isn't left at the end
  const by = (g: ProductGroup) => [g.categoryName, g.subCategoryName, g.brand];
  return out.sort((a, b) => by(a).map((x, i) => x.localeCompare(by(b)[i]!)).find((n) => n !== 0) ?? 0);
}

// the catalogue as the rows' dropdowns read it: only products with a pack size that can go on the order (a purchase
// order's: the items with no product yet too)
export function useCatalog(products: ProductGroup[], kind: OrderKind = "sale") {
  const groups = products
    .map((g) => ({ ...g, packs: g.packs.filter(orderable(kind)) }))
    .filter((g) => g.packs.length > 0);

  // each dropdown's options by name, narrowed by the picks above it
  const unique = <T extends { id: string; name: string }>(list: T[]) =>
    [...new Map(list.map((x) => [x.id, x])).values()].sort((a, b) => a.name.localeCompare(b.name));
  const categories = unique(groups.map((g) => ({ id: g.categoryId, name: titleCase(g.categoryName) })));
  const subCategories = (categoryId: string | null) =>
    unique(groups.filter((g) => g.categoryId === categoryId).map((g) => ({ id: g.subCategoryId, name: titleCase(g.subCategoryName) })));
  // the pack sizes of a pick: every brand's of its sub-category (an older order's row that named one: that brand's). Two
  // categories may each have a new sub-category of one name, so its category counts too
  const ofPick = (pick: RowPick) =>
    groups.filter(
      (g) =>
        g.subCategoryId === pick.subCategoryId &&
        (!isNewName(g.subCategoryId) || g.categoryId === pick.categoryId) &&
        (pick.groupKey === null || g.key === pick.groupKey),
    );
  const packs = (pick: RowPick) => [
    ...new Map(
      ofPick(pick)
        .flatMap((g) => g.packs)
        .sort((a, b) => a.packSize - b.packSize)
        .map((p) => [packKey(p), { id: packKey(p), name: packLabel(p.packSize, p.packSizeCode, p.packCount) }]),
    ).values(),
  ];
  const matching = (pick: RowPick) =>
    pick.subCategoryId && pick.pack ? ofPick(pick).flatMap((g) => g.packs.filter((p) => packKey(p) === pick.pack)) : [];

  // the products a row stands for, every brand's of its pack size (none for an item with no product yet)
  const productIds = (pick: RowPick) => matching(pick).flatMap((p) => (isAdded(p.productId) ? [] : [p.productId]));

  // how many are free for a row: every brand's together, less what orders hold (below 0 when stock went another way); a
  // named product's own, never past that. None when nothing is there any more
  function current(pick: RowPick) {
    const found = matching(pick);
    if (found.length === 0) return null;
    // (an active product's figures first, then an inactive one's, then those of an item with none)
    const p = found.find((x) => !isAdded(x.productId) && x.isActive) ?? found.find((x) => !isAdded(x.productId)) ?? found[0]!;
    return { free: Math.min(p.sizeFree, pick.groupKey ? p.unreservedQuantity : Infinity) };
  }

  // (one added on the row, with no pack size yet: its own name)
  const categoryName = (id: string | null) =>
    categories.find((c) => c.id === id)?.name ?? (id && isNewName(id) ? titleCase(newName(id)) : "");
  const subCategoryName = (categoryId: string | null, id: string | null) =>
    subCategories(categoryId).find((c) => c.id === id)?.name ?? (id && isNewName(id) ? titleCase(newName(id)) : "");

  return { empty: groups.length === 0, categories, subCategories, packs, productIds, current, categoryName, subCategoryName };
}

export type Catalog = ReturnType<typeof useCatalog>;
