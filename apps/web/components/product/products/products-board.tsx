"use client";

import { CircleAlert, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";

import { FilterPickRow, FilterSwitchRow, ListBar } from "~/components/ui/list-bar";
import { ADD_BUTTON, PAGE } from "~/components/ui/page-styles";
import { Spinner } from "~/components/ui/icons/spinner";
import { packLabel, titleCase } from "~/lib/format";
import { useCategories } from "~/providers/categories";
import { useProducts } from "~/providers/products";

import { CategoryPie } from "../categories/category-pie";
import { NewProductSheet } from "./new-product-sheet";
import { PriceCard } from "./price-card";
import { ProductSheet } from "./product-sheet";
import { type ProductGroup, ProductTile } from "./product-tile";
import { cn } from "~/lib/utils";

// every product as a tile, filtered by category and sub-category
export function ProductsBoard() {
  const t = useTranslations("products.items");

  // the filters: a category, then one of its sub-categories, and Show inactive
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [subCategoryId, setSubCategoryId] = useState<string | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const categories = useCategories(false);
  const category = categories.categories?.find((c) => c.id === categoryId);
  const subs = category?.subCategories ?? [];

  // the products for those filters
  const list = useProducts({
    categoryId: categoryId ?? undefined,
    subCategoryId: subCategoryId ?? undefined,
    includeInactive: showInactive,
  });

  // the search: every word typed must appear in the brand, name, category, sub-category or a pack size ("5 ltr")
  const [typed, setTyped] = useState("");
  const shown = useMemo(() => {
    const words = typed.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!list.products || words.length === 0) return list.products;
    return list.products.filter((g) => {
      const text = [
        g.brand,
        g.name,
        g.categoryName,
        g.subCategoryName,
        ...g.packs.map((p) => packLabel(p.packSize, p.packSizeCode, p.packCount)),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [list.products, typed]);

  // the open product sheet, found again on every change: by any of its pack sizes (the key changes when
  // the brand or sub-category is edited), else by the key (when the pack shown was just hidden)
  const [open, setOpen] = useState<{ key: string; packIds: string[]; packId: string } | null>(null);
  const opened =
    (open && list.products?.find((g) => g.packs.some((p) => open.packIds.includes(p.productId)))) ??
    list.products?.find((g) => g.key === open?.key) ??
    null;
  // keep the remembered key and pack ids current, so the next lookup still finds it
  useEffect(() => {
    if (opened && open && opened.key !== open.key)
      setOpen({ ...open, key: opened.key, packIds: opened.packs.map((p) => p.productId) });
  }, [opened, open]);
  // the price card zoomed in: the product (found again on every change, as the sheet is) and the pack size shown
  const [pricing, setPricing] = useState<{ packIds: string[]; packId: string } | null>(null);
  const priced =
    (pricing &&
      list.products?.find((g) => g.packs.some((p) => pricing.packIds.includes(p.productId)))) ??
    null;
  const closePrice = useCallback(() => setPricing(null), []);
  // the new-product form
  const [adding, setAdding] = useState(false);
  // the same form opened from a card's + (after its pack sizes): it starts with that product
  const [addingTo, setAddingTo] = useState<ProductGroup | null>(null);

  return (
    <main className={`${PAGE} pb-16`}>
      {/* everything behind an open sheet or the price card is inert: no taps, focus or scrolling of tiles and filters; in
          History's narrower column, centred */}
      <div
        inert={!!opened || adding || !!addingTo || !!priced}
        className="mx-auto w-full max-w-2xl"
      >
        {/* the page's name, for screen readers only: the heading below says it visually */}
        <h1 className="sr-only">{t("title")}</h1>

        {/* the insights (each category's quantity, as the Categories page's pie) with + Add product beside them (under them
            on a phone), as the Stock page's */}
        <div className="flex flex-col gap-4 sm:flex-row">
          <div className="sm:w-[26.25rem] sm:shrink-0">
            <CategoryPie />
          </div>
          <div className="flex flex-col gap-2 sm:flex-1">
            <button
              type="button"
              onClick={() => setAdding(true)}
              className={cn(ADD_BUTTON, "sm:w-full")}
            >
              <Plus className="size-5" aria-hidden /> {t("add")}
            </button>
          </div>
        </div>

        {/* how many are listed, then Filter (category, its sub-category, Show inactive in a popup) and the search */}
        <ListBar
          count={shown ? shown.length : null}
          countLabel={t("countLabel", { count: shown?.length ?? 0 })}
          setCount={(categoryId ? 1 : 0) + (subCategoryId ? 1 : 0) + (showInactive ? 1 : 0)}
          onClear={() => {
            setCategoryId(null);
            setSubCategoryId(null);
            setShowInactive(false);
          }}
          showLabel={t("showCount", { count: shown?.length ?? 0 })}
          filters={
            <>
              <FilterPickRow
                label={t("category")}
                allLabel={t("allCategories")}
                value={categoryId}
                options={(categories.categories ?? []).map((c) => ({
                  key: c.id,
                  label: titleCase(c.name),
                }))}
                onPick={(id) => {
                  setCategoryId(id);
                  setSubCategoryId(null);
                }}
              />
              {/* its sub-categories, once a category with some is picked */}
              {subs.length > 0 && (
                <FilterPickRow
                  label={t("subCategory")}
                  allLabel={t("allSubCategories")}
                  value={subCategoryId}
                  options={subs.map((s) => ({ key: s.id, label: titleCase(s.name) }))}
                  onPick={setSubCategoryId}
                />
              )}
              <FilterSwitchRow
                label={t("showInactive")}
                on={showInactive}
                onFlip={setShowInactive}
              />
            </>
          }
          search={{ label: t("search"), value: typed, onChange: setTyped, maxLength: 100 }}
        />

        {/* the tiles: as many of one size as fit (two on a phone), as a count's godown card lays its products, on an ivory
            card */}
        {list.loading ? (
          <p className="mt-16 flex items-center justify-center gap-2 text-ivory/70">
            <Spinner /> {t("loading")}
          </p>
        ) : list.loadFailed ? (
          <p role="alert" className="mt-16 flex items-center justify-center gap-2">
            <CircleAlert className="size-4" aria-hidden /> {t("loadError")}
          </p>
        ) : shown!.length === 0 ? (
          <p className="mt-16 text-center text-ivory/70">
            {typed.trim()
              ? t("noSearchMatch", { search: typed.trim() })
              : categoryId
                ? t("noMatch")
                : t("empty")}
          </p>
        ) : (
          // the cards on one ivory card, as a godown's products sit in its card
          <ul className="on-ivory mt-4 grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2 rounded-control bg-ivory p-3 text-chestnut">
            {shown!.map((group) => (
              <ProductTile
                key={group.key}
                group={group}
                onDetails={(packId) =>
                  setOpen({ key: group.key, packIds: group.packs.map((p) => p.productId), packId })
                }
                onPrice={(packId) =>
                  setPricing({ packIds: group.packs.map((p) => p.productId), packId })
                }
                onAdd={() => setAddingTo(group)}
              />
            ))}
          </ul>
        )}
      </div>

      {/* a pack size's details drawer, the price card, and the new-product form */}
      <ProductSheet group={opened} packId={open?.packId ?? null} onClose={() => setOpen(null)} />
      {priced && pricing && (
        <PriceCard
          group={priced}
          packId={pricing.packId}
          onPack={(packId) => setPricing((p) => (p ? { ...p, packId } : p))}
          onClose={closePrice}
        />
      )}
      <NewProductSheet open={adding} onClose={() => setAdding(false)} />
      {/* from a card's +: one more pack size for that product, its category, sub-category, brand and name filled in */}
      <NewProductSheet
        open={!!addingTo}
        onClose={() => setAddingTo(null)}
        from={
          addingTo
            ? {
                categoryId: addingTo.categoryId,
                subCategoryId: addingTo.subCategoryId,
                brand: titleCase(addingTo.brand),
                name: addingTo.name,
                packs: addingTo.packs,
              }
            : undefined
        }
      />
    </main>
  );
}
