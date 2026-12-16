"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { FilterPick, ListBar } from "~/components/ui/list-bar";
import { titleCase } from "~/lib/format";

import { type Pack, type ProductGroup, productTitle } from "../../../product/products/product-tile";
import { TILE_GRID } from "../cart-button";
import { Tile } from "../products-stage";
import { matches, sizeText, StageBox, wordsOf } from "./parts";

// what's picked in the filters, kept by the form so it stays while the cart is open
export type Browse = {
  categoryId: string | null;
  subCategoryId: string | null;
  brand: string | null;
};

// the products that can go in a cart (a sale's, or past an order's items the other products). On top the list bar: how
// many products, the category (always), the sub-category once a category is picked, the brand once a sub-category is
// (these two only with more than one to choose from), and the search; it stays there while the products scroll under it.
// Then the products in one list by name, with no category headings. What can't be added (a sale: no stock) stays,
// greyed out after the rest; so does a category or sub-category with nothing to add, not to be picked. What's picked is
// kept when an item is added and when coming back from the cart; the search clears once one is added
export function BrowseProducts({
  products,
  inCart,
  canAdd,
  onAdd,
  badge,
  browse,
  setBrowse,
  empty,
  backAbove,
  extra,
  flat = false,
}: {
  // each with only the pack sizes to list, those in the cart too
  products: ProductGroup[];
  // the pack sizes in the cart: not listed again
  inCart: string[];
  canAdd: (pack: Pack) => boolean;
  onAdd: (productId: string) => void;
  badge?: (pack: Pack) => ReactNode;
  browse: Browse;
  setBrowse: (b: Browse) => void;
  // said when there's nothing at all to add
  empty: string;
  // Back is above the stage
  backAbove: boolean;
  // a last card after the products (a purchase's New product)
  extra?: ReactNode;
  // under an order's items in the stage's box: no scrolling of its own
  flat?: boolean;
}) {
  const t = useTranslations("transactions.sale");
  const tp = useTranslations("products.items");
  const [search, setSearch] = useState("");

  // an item went in the cart: the search clears, so the next one isn't looked for under it
  const had = useRef(inCart.length);
  useEffect(() => {
    if (inCart.length > had.current) setSearch("");
    had.current = inCart.length;
  }, [inCart.length]);

  const listed = products.filter((g) => g.packs.length > 0);
  const addable = (g: ProductGroup) => g.packs.some(canAdd);
  // a category's or sub-category's choice: one with nothing in stock says so and can't be picked
  const choice = (id: string, name: string, of: ProductGroup[]) => {
    const none = !of.some(addable);
    return { id, name: titleCase(name), disabled: none, hint: none ? t("noStock") : undefined };
  };
  const unique = (list: { id: string; name: string }[]) =>
    [...new Map(list.map((x) => [x.id, x])).values()].sort((a, b) => a.name.localeCompare(b.name));

  // the category, its sub-categories, and the brands of the one picked (a lone category or sub-category counts as picked)
  const categories = unique(listed.map((g) => ({ id: g.categoryId, name: g.categoryName }))).map(
    (c) =>
      choice(
        c.id,
        c.name,
        listed.filter((g) => g.categoryId === c.id),
      ),
  );
  const category =
    categories.length === 1
      ? categories[0]!
      : (categories.find((c) => c.id === browse.categoryId) ?? null);
  const ofCategory = category ? listed.filter((g) => g.categoryId === category.id) : listed;
  const subs = !category
    ? []
    : unique(ofCategory.map((g) => ({ id: g.subCategoryId, name: g.subCategoryName }))).map((s) =>
        choice(
          s.id,
          s.name,
          ofCategory.filter((g) => g.subCategoryId === s.id),
        ),
      );
  const sub =
    subs.length === 1 ? subs[0]! : (subs.find((s) => s.id === browse.subCategoryId) ?? null);
  const ofSub = sub ? ofCategory.filter((g) => g.subCategoryId === sub.id) : ofCategory;
  const brands = sub ? [...new Set(ofSub.map((g) => g.brand))].sort() : [];
  const brand =
    brands.length > 1 && browse.brand && brands.includes(browse.brand) ? browse.brand : null;
  const ofBrand = brand ? ofSub.filter((g) => g.brand === brand) : ofSub;

  // the search: every word typed is in the product's name, its category, its sub-category or the pack size
  const words = wordsOf(search);
  const found = ofBrand
    .map((g) => ({
      ...g,
      packs: g.packs.filter((p) =>
        matches(words, `${productTitle(g)} ${g.categoryName} ${g.subCategoryName} ${sizeText(p)}`),
      ),
    }))
    .filter((g) => g.packs.length > 0);
  // what's in the cart isn't listed again
  const taken = new Set(inCart);
  const shown = found
    .map((g) => ({ ...g, packs: g.packs.filter((p) => !taken.has(p.productId)) }))
    .filter((g) => g.packs.length > 0)
    .sort((a, b) => productTitle(a).localeCompare(productTitle(b)));

  if (!listed.some(addable))
    return (
      <>
        <p className="py-6 text-center text-sm opacity-70">{empty}</p>
        {extra && <ul className={TILE_GRID}>{extra}</ul>}
      </>
    );
  return (
    <StageBox backAbove={backAbove} flat={flat}>
      <ListBar
        surface="ivory"
        count={shown.length}
        countLabel={tp("countLabel", { count: shown.length })}
        filters={
          <>
            {/* (a lone category reads All categories until it's picked) */}
            <FilterPick
              surface="ivory"
              label={t("category")}
              allLabel={t("allCategories")}
              value={categories.find((c) => c.id === browse.categoryId)?.id ?? null}
              options={categories.map((c) => ({
                key: c.id,
                label: c.name,
                disabled: c.disabled,
                hint: c.hint,
              }))}
              onPick={(id) => setBrowse({ categoryId: id, subCategoryId: null, brand: null })}
            />
            {subs.length > 1 && (
              <FilterPick
                surface="ivory"
                label={t("subCategory")}
                allLabel={t("allSubCategories")}
                value={sub?.id ?? null}
                options={subs.map((s) => ({
                  key: s.id,
                  label: s.name,
                  disabled: s.disabled,
                  hint: s.hint,
                }))}
                onPick={(id) => setBrowse({ ...browse, subCategoryId: id, brand: null })}
              />
            )}
            {brands.length > 1 && (
              <FilterPick
                surface="ivory"
                label={tp("brand")}
                allLabel={t("allBrands")}
                value={brand}
                options={brands.map((b) => ({ key: b, label: titleCase(b) }))}
                onPick={(b) => setBrowse({ ...browse, brand: b })}
              />
            )}
          </>
        }
        search={{ label: tp("search"), value: search, onChange: setSearch }}
      />

      {shown.length === 0 && (
        <p className="py-6 text-center text-sm opacity-70">
          {found.length > 0
            ? t("allInCart")
            : !category || categories.length === 1
              ? t("productNotFound")
              : t("notFound", {
                  name: brand
                    ? titleCase(brand)
                    : subs.length > 1 && sub
                      ? sub.name
                      : category.name,
                  level: brand ? "brand" : subs.length > 1 && sub ? "sub" : "category",
                })}
        </p>
      )}
      {/* the products, those that can't be added last */}
      {(shown.length > 0 || extra) && (
        <ul className={TILE_GRID}>
          {[...shown.filter(addable), ...shown.filter((g) => !addable(g))].map((g) => (
            <Tile
              key={g.key}
              group={g}
              badge={badge}
              canAdd={canAdd}
              onAdd={onAdd}
              phoneShort={false}
            />
          ))}
          {extra}
        </ul>
      )}
    </StageBox>
  );
}
