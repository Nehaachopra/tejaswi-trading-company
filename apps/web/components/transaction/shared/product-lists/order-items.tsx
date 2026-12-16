"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { FilterPick, ListBar } from "~/components/ui/list-bar";
import { titleCase } from "~/lib/format";

import { matches, sizeText, StageBox, wordsOf } from "./parts";

// the brand filter's choice for the items with none
const ANY = "|any|";

// what's picked in the filters, kept by the form so it stays while the cart is open
export type OrderBrowse = { category: string | null; sub: string | null; brand: string | null };

// an item of the order still to add: its names and pack size (to filter and search), and its card
export type OrderEntry = {
  line: Parameters<typeof sizeText>[0] & { category: string; subCategory: string; title: string };
  // none: any brand
  brand: string | null;
  // false (a dispatch with none left): listed last
  canAdd: boolean;
  card: ReactNode;
};

// an order being dispatched (a sale) or received (a purchase): a card for each item it still waits for and the cart
// doesn't have, in the order's own sequence. On top the list bar: how many items, the category (always), the
// sub-category once a category is picked, the brand once a sub-category is (these two only with more than one to choose
// from), and the search. What can't be added comes last
export function OrderItems({
  items,
  cartCount,
  browse,
  setBrowse,
  flat = false,
}: {
  items: OrderEntry[];
  // how many are in the cart: one more clears the search
  cartCount: number;
  browse: OrderBrowse;
  setBrowse: (b: OrderBrowse) => void;
  // inside the stage's own box (with other products under it): no scrolling of its own
  flat?: boolean;
}) {
  const t = useTranslations("transactions.sale");
  const [search, setSearch] = useState("");

  // an item went in the cart: the search clears
  const had = useRef(cartCount);
  useEffect(() => {
    if (cartCount > had.current) setSearch("");
    had.current = cartCount;
  }, [cartCount]);

  // the filters, each from what the one before leaves
  const unique = (list: string[]) => [...new Set(list)].sort((a, b) => a.localeCompare(b));
  const brandOf = (w: OrderEntry) => w.brand ?? ANY;
  const categories = unique(items.map((w) => w.line.category));
  const category = categories.find((c) => c === browse.category) ?? null;
  const ofCategory = category ? items.filter((w) => w.line.category === category) : items;
  const subs =
    category || categories.length === 1 ? unique(ofCategory.map((w) => w.line.subCategory)) : [];
  const sub = subs.length === 1 ? subs[0]! : (subs.find((s) => s === browse.sub) ?? null);
  const ofSub = sub ? ofCategory.filter((w) => w.line.subCategory === sub) : ofCategory;
  const brands = sub ? unique(ofSub.map(brandOf)) : [];
  const brand = brands.length > 1 ? (brands.find((b) => b === browse.brand) ?? null) : null;
  const words = wordsOf(search);
  const shown = ofSub.filter(
    (w) =>
      (!brand || brandOf(w) === brand) &&
      matches(
        words,
        `${w.line.title} ${w.line.subCategory} ${w.line.category} ${sizeText(w.line)} ${w.brand === null ? t("anyBrand.name") : ""}`,
      ),
  );
  const brandName = (b: string) => (b === ANY ? t("anyBrand.name") : titleCase(b));

  return (
    <StageBox flat={flat}>
      {items.length === 0 ? (
        <p className="py-6 text-center text-sm opacity-70">{t("allOrderedInCart")}</p>
      ) : (
        <>
          <ListBar
            surface="ivory"
            count={shown.length}
            countLabel={t("items")}
            filters={
              <>
                <FilterPick
                  surface="ivory"
                  label={t("category")}
                  allLabel={t("allCategories")}
                  value={category}
                  options={categories.map((c) => ({ key: c, label: titleCase(c) }))}
                  onPick={(c) => setBrowse({ category: c, sub: null, brand: null })}
                />
                {subs.length > 1 && (
                  <FilterPick
                    surface="ivory"
                    label={t("subCategory")}
                    allLabel={t("allSubCategories")}
                    value={sub}
                    options={subs.map((s) => ({ key: s, label: titleCase(s) }))}
                    onPick={(s) => setBrowse({ ...browse, sub: s, brand: null })}
                  />
                )}
                {brands.length > 1 && (
                  <FilterPick
                    surface="ivory"
                    label={t("brand")}
                    allLabel={t("allBrands")}
                    value={brand}
                    options={brands.map((b) => ({ key: b, label: brandName(b) }))}
                    onPick={(b) => setBrowse({ ...browse, brand: b })}
                  />
                )}
              </>
            }
            search={{ label: t("searchItems"), value: search, onChange: setSearch }}
          />
          {shown.length === 0 ? (
            <p className="py-6 text-center text-sm opacity-70">{t("notOnOrder")}</p>
          ) : (
            // (godown tiles' rows: one to a line on a phone, three across from sm)
            <ul className="grid w-full gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {[...shown.filter((w) => w.canAdd), ...shown.filter((w) => !w.canAdd)].map(
                (w) => w.card,
              )}
            </ul>
          )}
        </>
      )}
    </StageBox>
  );
}
