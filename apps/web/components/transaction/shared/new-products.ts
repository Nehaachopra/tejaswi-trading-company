import { useState } from "react";

import { categoryInput, isNewName, newName, newNameId } from "~/providers/categories";

import { categoryUnits } from "../../product/products/pack-draft";
import type { Pack, ProductGroup } from "../../product/products/product-tile";

// products added while a transaction is filled in: held on the form only, and made in the transaction's own save, so
// one left unsaved leaves nothing in the Products list

// a new product as its popup gives it: one pack size, with its GST %. A category or sub-category not saved yet has
// `new:<name>` for its id
export type NewProduct = Pick<ProductGroup, "categoryId" | "categoryName" | "subCategoryId" | "subCategoryName" | "brand"> &
  Pick<Pack, "packSize" | "packSizeCode" | "packCount"> & { gstPercent: number };

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

// the units a category's products are sold in, the category by its id, or while it's only a name by that (an inactive
// one's too)
export const unitsOf = (products: ProductGroup[], categoryId: string | null) =>
  categoryUnits(
    products.map((g) => (categoryId && isNewName(categoryId) && same(g.categoryName, newName(categoryId)) ? { ...g, categoryId } : g)),
    categoryId,
  );

// the same sub-category: by its id, or while it's only a name by that
type Place = Pick<ProductGroup, "categoryName" | "subCategoryId" | "subCategoryName">;
const sameSub = (a: Place, b: Place) =>
  a.subCategoryId === b.subCategoryId || (same(a.categoryName, b.categoryName) && same(a.subCategoryName, b.subCategoryName));

// a sub-category's products
export const inSub = (products: ProductGroup[], place: Place) => products.filter((g) => sameSub(g, place));

// the one already there with the same sub-category, brand and pack size, if any
export function sameProduct(products: ProductGroup[], p: Omit<NewProduct, "gstPercent">) {
  for (const group of products) {
    if (!sameSub(group, p) || group.name || !same(group.brand, p.brand)) continue;
    const pack = group.packs.find((k) => k.packSize === p.packSize && k.packSizeCode === p.packSizeCode && k.packCount === p.packCount);
    if (pack) return { group, pack };
  }
  return null;
}

// a new product as a card: nothing of it held, no price yet
function cardOf(p: NewProduct, productId: string): ProductGroup {
  return {
    // (marks it as not saved yet)
    key: newNameId(productId),
    categoryId: p.categoryId,
    categoryName: p.categoryName.toLowerCase(),
    subCategoryId: p.subCategoryId,
    subCategoryName: p.subCategoryName.toLowerCase(),
    brand: p.brand.trim().toLowerCase(),
    name: null,
    hsn4Digit: null,
    imageUrl: null,
    packs: [
      {
        productId,
        packSizeCode: p.packSizeCode,
        packSize: p.packSize,
        packCount: p.packCount,
        hsn8Digit: null,
        quantity: 0,
        reservedQuantity: 0,
        unreservedQuantity: 0,
        sizeFree: 0,
        quantitySold: 0,
        priceAfterGst: null,
        priceBeforeGst: null,
        gstPercent: p.gstPercent,
        weightedAverageCost: null,
        imageUrl: null,
        isActive: true,
      },
    ],
  };
}

// the form's new products, and the inactive ones to be made active, each one pack size under an id. `productsWith`
// puts them after the saved ones; `savedWith` is what the save takes for those in the cart
export function useNewProducts() {
  const [added, setAdded] = useState<{ group: ProductGroup; isNew: boolean }[]>([]);
  const idOf = (a: { group: ProductGroup }) => a.group.packs[0]!.productId;

  // a new one, under an id of the form's own until it's saved
  function addNew(p: NewProduct) {
    const id = crypto.randomUUID();
    setAdded((all) => [...all, { group: cardOf(p, id), isNew: true }]);
    return id;
  }
  // an inactive one, to be made active with the save
  function bringBack(group: ProductGroup, pack: Pack) {
    const one = { group: { ...group, key: pack.productId, packs: [{ ...pack, isActive: true }] }, isNew: false };
    setAdded((all) => (all.some((a) => idOf(a) === pack.productId) ? all : [...all, one]));
    return pack.productId;
  }

  return {
    addNew,
    bringBack,
    isNew: (productId: string) => added.some((a) => a.isNew && idOf(a) === productId),
    // (one made active meanwhile is in the saved ones already)
    productsWith: (saved: ProductGroup[]) => {
      if (added.length === 0) return saved;
      const there = new Set(saved.flatMap((g) => g.packs.map((p) => p.productId)));
      return [...saved, ...added.filter((a) => !there.has(idOf(a))).map((a) => a.group)];
    },
    savedWith: (cart: string[]) => {
      const bought = added.filter((a) => cart.includes(idOf(a)));
      const fresh = bought.filter((a) => a.isNew);
      return {
        newProducts: fresh.map(({ group: g }) => {
          const { packSizeCode, packSize, packCount, gstPercent } = g.packs[0]!;
          return { fromPurchase: true, ...categoryInput(g.categoryId, g.subCategoryId), brand: g.brand, packs: [{ packSizeCode, packSize, packCount, gstPercent: gstPercent! }] };
        }),
        makeActive: bought.filter((a) => !a.isNew).map(idOf),
        // a cart line's product: one saved, or which of the new ones
        productOf: (productId: string) => {
          const i = fresh.findIndex((a) => idOf(a) === productId);
          return i < 0 ? { productId } : { productId: null, newPack: { product: i, pack: 0 } };
        },
      };
    },
  };
}
