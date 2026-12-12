"use client";

import { Pencil, Plus } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { FilterPick, ListBar } from "~/components/ui/list-bar";
import { packLabel, titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";

import type { Pack } from "../../product/products/product-tile";
import { TILE_GRID } from "../shared/cart-button";
import { PACK_TAG } from "../shared/product-details-card";
import { Tile } from "../shared/products-stage";
import { matches, sizeText, StageBox, StageFoot, StageSection, wordsOf } from "./stage-parts";
import { useSaleEntry } from "./state";

// the brand filter's choice for the items with none
const ANY = "|any|";

// a dispatch on a sale order: a card for each item the order still waits for and the cart doesn't have, under their
// categories' headings. On top the list bar: how many items, the category, the sub-category once a category is picked,
// the brand once a sub-category is (each only with more than one to choose from), and the search. An item with its
// brand: the same card as any sale's. One of any brand: no name, price or photo; its Add opens the popup that shares it
// out among the brands. What has no stock left comes last, greyed out with "Out of stock". At the end, Add other products
export function OrderStage({ badge }: { badge: (pack: Pack) => ReactNode }) {
  const {
    t,
    products,
    order,
    lines,
    packOf,
    freeOf,
    itemLeft,
    anyLineOf,
    anyPart,
    ownPart,
    freeForAny,
    cartRows,
    setCardFor,
    openChoices,
    orderBrowse,
    setOrderBrowse,
    setOthersOpen,
    isAdmin,
    openOrderEdit,
  } = useSaleEntry();
  const [search, setSearch] = useState("");

  // an item went in the cart: the search clears
  const inCart = useRef(cartRows.length);
  useEffect(() => {
    if (cartRows.length > inCart.current) setSearch("");
    inCart.current = cartRows.length;
  }, [cartRows.length]);

  // what's still to add: each item with its product (one with a brand), and whether any of it can be sold now. One in
  // the cart leaves the list, unless the order needs more of it and there's none left to send: it stays, "Out of stock"
  const waiting = (order?.lines ?? [])
    .filter((l) => itemLeft(l) > 0)
    .flatMap((l) => {
      const product = l.productId ? packOf(l.productId) : null;
      // the products that can go for it, and how many of each the cart sends for it and how many more there are
      const packs = l.productId
        ? product
          ? [product.pack]
          : []
        : products.flatMap((g) =>
            g.packs.filter((p) => p.gstPercent != null && anyLineOf(p.productId)?.id === l.id),
          );
      let sent = 0;
      let more = 0;
      for (const p of packs) {
        const line = lines.find((c) => c.productId === p.productId);
        const part = line ? (l.productId ? ownPart(line) : anyPart(line)) : null;
        const going = Number(part?.quantity) || 0;
        sent += going;
        // (a named product's free packs: less all the cart sends of it)
        const free = l.productId
          ? freeOf(p) - (Number(line?.quantity) || 0)
          : freeForAny(p) - going;
        if (p.gstPercent != null) more += Math.max(0, free);
      }
      if (sent >= itemLeft(l) || (sent > 0 && more > 0)) return [];
      const inStock = more > 0;
      return [
        {
          line: l,
          product,
          inStock,
          brand: l.productId ? (product?.group.brand ?? l.title) : ANY,
        },
      ];
    });

  // the filters, each from what the one before leaves
  const unique = (list: string[]) => [...new Set(list)].sort((a, b) => a.localeCompare(b));
  const categories = unique(waiting.map((w) => w.line.category));
  const category = categories.find((c) => c === orderBrowse.category) ?? null;
  const ofCategory = category ? waiting.filter((w) => w.line.category === category) : waiting;
  const subs =
    category || categories.length === 1 ? unique(ofCategory.map((w) => w.line.subCategory)) : [];
  const sub = subs.length === 1 ? subs[0]! : (subs.find((s) => s === orderBrowse.sub) ?? null);
  const ofSub = sub ? ofCategory.filter((w) => w.line.subCategory === sub) : ofCategory;
  const brands = sub ? unique(ofSub.map((w) => w.brand)) : [];
  const brand = brands.length > 1 ? (brands.find((b) => b === orderBrowse.brand) ?? null) : null;
  const words = wordsOf(search);
  const shown = ofSub.filter(
    ({ line, brand: of }) =>
      (!brand || of === brand) &&
      matches(
        words,
        `${line.title} ${line.subCategory} ${line.category} ${sizeText(line)} ${line.productId ? "" : t("anyBrand.name")}`,
      ),
  );
  const brandName = (b: string) => (b === ANY ? t("anyBrand.name") : titleCase(b));

  const tiles = (list: typeof shown) => (
    <ul className={TILE_GRID}>
      {[...list.filter((w) => w.inStock), ...list.filter((w) => !w.inStock)].map((w) =>
        w.product ? (
          <Tile
            key={w.line.id}
            group={{ ...w.product.group, packs: [w.product.pack] }}
            ordered={false}
            orderLeft={() => 0}
            badge={badge}
            canAdd={() => w.inStock}
            offLabel={t("outOfStock")}
            onAdd={setCardFor}
            phoneShort={false}
          />
        ) : (
          <PlainTile
            key={w.line.id}
            size={packLabel(w.line.packSize, w.line.packSizeCode, w.line.packCount)}
            // (a product made inactive or deleted since: its name, and that it can't be sold)
            name={w.line.productId ? titleCase(w.line.title) : null}
            under={`${titleCase(w.line.category)} | ${titleCase(w.line.subCategory)}`}
            off={w.inStock ? null : t(w.line.productId ? "notAvailable" : "outOfStock")}
            onAdd={() => openChoices(w.line.id)}
          />
        ),
      )}
    </ul>
  );

  return (
    <div className="flex flex-col gap-4">
      {/* Edit order (the admin's): the order's own edit form, then back here with the cart as it was */}
      {isAdmin && (
        <button
          type="button"
          onClick={openOrderEdit}
          className="-mb-1 flex min-h-9 w-fit items-center gap-1.5 self-end text-sm font-semibold underline-offset-4 hover:underline"
        >
          <Pencil className="size-4 shrink-0" aria-hidden /> {t("editOrder")}
        </button>
      )}
      <StageBox>
        {waiting.length === 0 ? (
          <p className="py-6 text-center text-sm opacity-70">{t("allOrderedInCart")}</p>
        ) : (
          <>
            <ListBar
              surface="ivory"
              count={shown.length}
              countLabel={t("items")}
              filters={
                <>
                  {categories.length > 1 && (
                    <FilterPick
                      surface="ivory"
                      label={t("category")}
                      allLabel={t("allCategories")}
                      value={category}
                      options={categories.map((c) => ({ key: c, label: titleCase(c) }))}
                      onPick={(c) => setOrderBrowse({ category: c, sub: null, brand: null })}
                    />
                  )}
                  {subs.length > 1 && (
                    <FilterPick
                      surface="ivory"
                      label={t("subCategory")}
                      allLabel={t("allSubCategories")}
                      value={sub}
                      options={subs.map((s) => ({ key: s, label: titleCase(s) }))}
                      onPick={(s) => setOrderBrowse({ ...orderBrowse, sub: s, brand: null })}
                    />
                  )}
                  {brands.length > 1 && (
                    <FilterPick
                      surface="ivory"
                      label={t("brand")}
                      allLabel={t("allBrands")}
                      value={brand}
                      options={brands.map((b) => ({ key: b, label: brandName(b) }))}
                      onPick={(b) => setOrderBrowse({ ...orderBrowse, brand: b })}
                    />
                  )}
                </>
              }
              search={{ label: t("searchItems"), value: search, onChange: setSearch }}
            />
            {shown.length === 0 ? (
              <p className="py-6 text-center text-sm opacity-70">{t("notOnOrder")}</p>
            ) : category ? (
              tiles(shown)
            ) : (
              // a section per category
              categories
                .map((c) => ({ name: c, list: shown.filter((w) => w.line.category === c) }))
                .filter((c) => c.list.length > 0)
                .map((c) => (
                  <StageSection key={c.name} name={titleCase(c.name)}>
                    {tiles(c.list)}
                  </StageSection>
                ))
            )}
          </>
        )}
        {/* anything the order doesn't have */}
        <button
          type="button"
          onClick={() => setOthersOpen(true)}
          className="flex min-h-11 w-full shrink-0 items-center justify-center gap-2 rounded-control border border-chestnut/35 px-4 text-sm font-semibold hover:bg-chestnut/[0.06] sm:w-auto sm:self-center"
        >
          <Plus className="size-4.5 shrink-0" aria-hidden /> {t("addOthers")}
        </button>
      </StageBox>
      <StageFoot />
    </div>
  );
}

// an order's item with no product of its own, laid out as a product's card: the pack size, the category | sub-category,
// an empty photo, and Add. `off`: why it can't be added, greyed out
function PlainTile({
  size,
  name,
  under,
  off,
  onAdd,
}: {
  size: string;
  name: string | null;
  under: string;
  off: string | null;
  onAdd: () => void;
}) {
  const { t } = useSaleEntry();
  return (
    <li
      className={cn(
        "flex min-w-0 flex-col gap-2 rounded-control border border-chestnut/15 p-3.5",
        off && "opacity-55",
      )}
    >
      <span className={PACK_TAG}>{size}</span>
      <div className="min-w-0">
        {name && <p className="truncate font-heading text-base font-bold leading-6">{name}</p>}
        <p className="truncate text-xs opacity-70" title={under}>
          {under}
        </p>
      </div>
      <div aria-hidden className="aspect-square w-full rounded-control bg-current/6" />
      <div className="mt-auto flex flex-col items-center justify-center">
        {off ? (
          <span className="flex min-h-9 items-center text-xs font-semibold opacity-70">{off}</span>
        ) : (
          <button
            type="button"
            onClick={onAdd}
            aria-label={`${t("add")}: ${under} ${size}`}
            className="flex w-full items-center justify-center gap-2 rounded-control border border-chestnut/35 p-2 text-xs font-semibold hover:bg-chestnut/[0.06]"
          >
            <Plus className="size-4.5" aria-hidden /> {t("add")}
          </button>
        )}
      </div>
    </li>
  );
}
