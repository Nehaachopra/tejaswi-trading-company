"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { FilterPick, ListBar } from "~/components/ui/list-bar";
import { titleCase } from "~/lib/format";

import { type Pack, type ProductGroup, productTitle } from "../../product/products/product-tile";
import { TILE_GRID } from "../shared/cart-button";
import { Tile } from "../shared/products-stage";
import { matches, sizeText, StageBox, StageFoot, StageSection, wordsOf } from "./stage-parts";
import { useSaleEntry } from "./state";

// the products of a sale that's not on an order (or past the order's items, on one that is). On top the list bar: how many
// products, the category (always), the sub-category once a category is picked, the brand once a sub-category is (these
// two only with more than one to choose from), and the search; it stays there while the products scroll under it. Then the products
// under their categories' headings (one picked: under its sub-categories'). What has no stock stays, greyed out after the
// rest with "No stock"; so does a category or sub-category with nothing in stock, not to be picked. What's picked is kept
// when an item is added and when coming back from the cart; the search clears once one is added
export function BrowseStage({ badge }: { badge: (pack: Pack) => ReactNode }) {
  const { t, products, lines, setCardFor, sellable, onOrder, browse, setBrowse } = useSaleEntry();
  const tp = useTranslations("products.items");
  const [search, setSearch] = useState("");

  // an item went in the cart: the search clears, so the next one isn't looked for under it
  const inCart = useRef(lines.length);
  useEffect(() => {
    if (lines.length > inCart.current) setSearch("");
    inCart.current = lines.length;
  }, [lines.length]);

  // every product with a pack size that can be sold once in stock (it has a GST %). A dispatch: not what the order has
  // (any brand's too), which goes from its own items, up to what was ordered
  const listed = products.map((g) => ({ ...g, packs: g.packs.filter((p) => p.gstPercent != null && !onOrder(p.productId)) })).filter((g) => g.packs.length > 0);
  const inStock = (g: ProductGroup) => g.packs.some(sellable);
  // a category's or sub-category's choice: one with nothing in stock says so and can't be picked
  const choice = (id: string, name: string, of: ProductGroup[]) => {
    const none = !of.some(inStock);
    return { id, name: titleCase(name), disabled: none, hint: none ? t("noStock") : undefined };
  };
  const unique = (list: { id: string; name: string }[]) =>
    [...new Map(list.map((x) => [x.id, x])).values()].sort((a, b) => a.name.localeCompare(b.name));

  // the category, its sub-categories, and the brands of the one picked (a lone category or sub-category counts as picked)
  const categories = unique(listed.map((g) => ({ id: g.categoryId, name: g.categoryName }))).map((c) =>
    choice(
      c.id,
      c.name,
      listed.filter((g) => g.categoryId === c.id),
    ),
  );
  const category = categories.length === 1 ? categories[0]! : (categories.find((c) => c.id === browse.categoryId) ?? null);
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
  const sub = subs.length === 1 ? subs[0]! : (subs.find((s) => s.id === browse.subCategoryId) ?? null);
  const ofSub = sub ? ofCategory.filter((g) => g.subCategoryId === sub.id) : ofCategory;
  const brands = sub ? [...new Set(ofSub.map((g) => g.brand))].sort() : [];
  const brand = brands.length > 1 && browse.brand && brands.includes(browse.brand) ? browse.brand : null;
  const ofBrand = brand ? ofSub.filter((g) => g.brand === brand) : ofSub;

  // the search: every word typed is in the product's name, its category, its sub-category or the pack size
  const words = wordsOf(search);
  const found = ofBrand
    .map((g) => ({
      ...g,
      packs: g.packs.filter((p) => matches(words, `${productTitle(g)} ${g.categoryName} ${g.subCategoryName} ${sizeText(p)}`)),
    }))
    .filter((g) => g.packs.length > 0);
  // what's in the cart isn't listed again
  const taken = new Set(lines.map((l) => l.productId));
  const shown = found
    .map((g) => ({ ...g, packs: g.packs.filter((p) => !taken.has(p.productId)) }))
    .filter((g) => g.packs.length > 0);
  // a section's products, those with no stock last
  const tiles = (list: ProductGroup[]) => (
    <ul className={TILE_GRID}>
      {[...list.filter(inStock), ...list.filter((g) => !inStock(g))].map((g) => (
        <Tile
          key={g.key}
          group={g}
          ordered={false}
          orderLeft={() => 0}
          badge={badge}
          canAdd={sellable}
          onAdd={setCardFor}
          phoneShort={false}
        />
      ))}
    </ul>
  );

  return (
    <div className="flex flex-col gap-4">
      {!listed.some(inStock) ? (
        <p className="py-6 text-center text-sm opacity-70">{t("noProducts")}</p>
      ) : (
        <StageBox>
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
                  options={categories.map((c) => ({ key: c.id, label: c.name, disabled: c.disabled, hint: c.hint }))}
                  onPick={(id) => setBrowse({ categoryId: id, subCategoryId: null, brand: null })}
                />
                {subs.length > 1 && (
                  <FilterPick
                    surface="ivory"
                    label={t("subCategory")}
                    allLabel={t("allSubCategories")}
                    value={sub?.id ?? null}
                    options={subs.map((s) => ({ key: s.id, label: s.name, disabled: s.disabled, hint: s.hint }))}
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

          {shown.length === 0 ? (
            <p className="py-6 text-center text-sm opacity-70">
              {found.length > 0
                ? t("allInCart")
                : !category || categories.length === 1
                  ? t("productNotFound")
                  : t("notFound", {
                      name: brand ? titleCase(brand) : subs.length > 1 && sub ? sub.name : category.name,
                      level: brand ? "brand" : subs.length > 1 && sub ? "sub" : "category",
                    })}
            </p>
          ) : sub ? (
            tiles(shown)
          ) : (
            // a section per category, or per sub-category of the one picked
            (category ? subs : categories)
              .map((s) => ({ ...s, list: shown.filter((g) => (category ? g.subCategoryId : g.categoryId) === s.id) }))
              .filter((s) => s.list.length > 0)
              .map((s) => (
                <StageSection key={s.id} name={s.name}>
                  {tiles(s.list)}
                </StageSection>
              ))
          )}
        </StageBox>
      )}

      <StageFoot />
    </div>
  );
}
