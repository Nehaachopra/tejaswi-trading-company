import { useState } from "react";

import { categoryInput, newNameId } from "~/providers/categories";

import type { Pack, ProductGroup } from "../../product/products/product-tile";

// products added while a transaction is filled in: held on the form only, and made in the transaction's own save, so
// one left unsaved leaves nothing in the Products list

// a new product as its popup gives it: one pack size, with its GST %. A category or sub-category not saved yet has
// `new:<name>` for its id
export type NewProduct = Pick<ProductGroup, "categoryId" | "categoryName" | "subCategoryId" | "subCategoryName" | "brand"> &
  Pick<Pack, "packSize" | "packSizeCode" | "packCount"> & {
    gstPercent: number;
    // optional: its name, and its HSN (4 or 8 digits)
    name?: string;
    hsn?: string;
  };

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

// the same sub-category: by its id, or while it's only a name by that
type Place = Pick<ProductGroup, "categoryName" | "subCategoryId" | "subCategoryName">;
const sameSub = (a: Place, b: Place) =>
  a.subCategoryId === b.subCategoryId || (same(a.categoryName, b.categoryName) && same(a.subCategoryName, b.subCategoryName));

// a sub-category's products
export const inSub = (products: ProductGroup[], place: Place) => products.filter((g) => sameSub(g, place));

// the one already there with the same sub-category, brand, name and pack size, if any
export function sameProduct(products: ProductGroup[], p: Omit<NewProduct, "gstPercent">) {
  for (const group of products) {
    if (!sameSub(group, p) || !same(group.brand, p.brand) || !same(group.name ?? "", p.name ?? "")) continue;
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
    name: p.name?.trim().toLowerCase() || null,
    hsn4Digit: p.hsn ? p.hsn.slice(0, 4) : null,
    imageUrl: null,
    packs: [
      {
        productId,
        packSizeCode: p.packSizeCode,
        packSize: p.packSize,
        packCount: p.packCount,
        hsn8Digit: p.hsn?.length === 8 ? p.hsn : null,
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
    // a pack size of a brand already listed joins that brand's card, as its other sizes; anything else is a card of its own
    productsWith: (saved: ProductGroup[]) => {
      if (added.length === 0) return saved;
      const there = new Set(saved.flatMap((g) => g.packs.map((p) => p.productId)));
      const groups = saved.map((g) => ({ ...g, packs: [...g.packs] }));
      for (const { group: a } of added.filter((x) => !there.has(idOf(x)))) {
        const home = groups.find((g) => sameSub(g, a) && same(g.brand, a.brand) && same(g.name ?? "", a.name ?? ""));
        if (home) home.packs.push(...a.packs);
        else groups.push({ ...a, packs: [...a.packs] });
      }
      return groups;
    },
    savedWith: (cart: string[]) => {
      const bought = added.filter((a) => cart.includes(idOf(a)));
      const fresh = bought.filter((a) => a.isNew);
      return {
        newProducts: fresh.map(({ group: g }) => {
          const { packSizeCode, packSize, packCount, gstPercent, hsn8Digit } = g.packs[0]!;
          return {
            fromPurchase: true,
            ...categoryInput(g.categoryId, g.subCategoryId),
            brand: g.brand,
            name: g.name ?? undefined,
            hsn4Digit: g.hsn4Digit ?? undefined,
            hsn8Digit: hsn8Digit ?? undefined,
            packs: [{ packSizeCode, packSize, packCount, gstPercent: gstPercent! }],
          };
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
