"use client";

import { Box, CircleAlert, Pencil, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";

import { FilterPick, FilterToggle, ListBar } from "~/components/ui/list-bar";
import { PageHead } from "~/components/ui/page-head";
import { MAIN_ON_IVORY, PAGE } from "~/components/ui/page-styles";
import { Spinner } from "~/components/ui/icons/spinner";
import { packLabel, titleCase } from "~/lib/format";
import { useCategories } from "~/providers/categories";
import { useProducts } from "~/providers/products";

import { CategoryPie } from "../categories/category-pie";
import { CategoryPopup } from "../categories/category-popup";
import { CategoryQuantities } from "../categories/category-quantities";
import { NewProductSheet } from "./new-product-sheet";
import { PriceCard } from "./price-card";
import { type ProductGroup, ProductTile } from "./product-tile";

// every product as a tile, filtered by category and sub-category
export function ProductsBoard() {
  const t = useTranslations("products.items");
  const tc = useTranslations("products.categories");
  const tg = useTranslations("stock.godowns");

  // the filters: a category, then one of its sub-categories, and Show inactive
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [subCategoryId, setSubCategoryId] = useState<string | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const categories = useCategories(false);
  // every category, inactive ones too: what a heading's Edit opens (a product can sit in an inactive category)
  const allCategories = useCategories(true);
  // the category whose popup is open; read from the list each time, so the popup follows every change
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const editingCategory = allCategories.categories?.find((c) => c.id === editingCategoryId) ?? null;
  // the category whose quantities are open (Quantity beside its heading)
  const [quantitiesOf, setQuantitiesOf] = useState<{ id: string; name: string } | null>(null);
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

  // what's shown, a group per category, in the Categories page's order (any category not listed there after them)
  const byCategory = useMemo(() => {
    const order = (categories.categories ?? []).map((c) => c.id);
    const groups = new Map<string, { id: string; name: string; products: ProductGroup[] }>();
    for (const g of shown ?? []) {
      const id = g.categoryId ?? "";
      if (!groups.has(id)) groups.set(id, { id, name: g.categoryName ?? "", products: [] });
      groups.get(id)!.products.push(g);
    }
    const rank = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length);
    return [...groups.values()].sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name));
  }, [shown, categories.categories]);

  // how many items (pack sizes) are listed: the active ones, the inactive too with Show inactive
  const items = (shown ?? []).reduce(
    (n, g) => n + g.packs.filter((p) => showInactive || p.isActive).length,
    0,
  );

  // the open product sheet, found again on every change: by any of its pack sizes (the key changes when
  // the brand or sub-category is edited), else by the key (when the pack shown was just hidden)
  const [open, setOpen] = useState<{ key: string; packIds: string[]; packId: string } | null>(null);
  const opened =
    (open && list.products?.find((g) => g.packs.some((p) => open.packIds.includes(p.productId)))) ??
    list.products?.find((g) => g.key === open?.key) ??
    null;
  // the pack size being edited
  const openedPack = opened?.packs.find((p) => p.productId === open?.packId) ?? null;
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
    <main className={`${PAGE} pb-16 flex flex-col gap-3 w-full`}>
      {/* everything behind an open sheet or the price card is inert: no taps, focus or scrolling of tiles and filters;
          the page's full width, as Stock's */}
      <div inert={!!opened || adding || !!addingTo || !!priced || !!editingCategory || !!quantitiesOf} className="flex w-full flex-col gap-3">
        {/* the page's name, for screen readers only: the heading below says it visually */}
        <h1 className="sr-only">{t("title")}</h1>

        {/* the head on an ivory card, as Stock's: the insights (each category's quantity, as the Categories page's pie)
            on the left, + Add product on the right (under the insights on a phone) */}
        <PageHead
          insights={<CategoryPie />}
          actions={
            <button type="button" onClick={() => setAdding(true)} className={MAIN_ON_IVORY}>
              <Plus className="size-5" aria-hidden /> {t("add")}
            </button>
          }
        />

        {/* how many products, categories and items (pack sizes) are listed, then Filter (category, its sub-category,
            Show inactive in a popup) and the search */}
        <ListBar
          stats={[
            { value: shown ? shown.length : null, label: t("countLabel", { count: shown?.length ?? 0 }) },
            { value: shown ? byCategory.length : null, label: tc("countLabel", { count: byCategory.length }) },
            { value: shown ? items : null, label: tg("itemsLabel") },
          ]}
          filters={
            <>
              <FilterPick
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
                <FilterPick
                  label={t("subCategory")}
                  allLabel={t("allSubCategories")}
                  value={subCategoryId}
                  options={subs.map((s) => ({ key: s.id, label: titleCase(s.name) }))}
                  onPick={setSubCategoryId}
                />
              )}
              <FilterToggle
                label={t("showInactive")}
                on={showInactive}
                onFlip={setShowInactive}
              />
            </>
          }
          search={{ label: t("search"), value: typed, onChange: setTyped, maxLength: 100 }}
        />

        {/* the tiles: as many of one size as fit (two on a phone), grouped by category */}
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
          // a section per category, as History's months: its name stuck under the filters while its cards scroll, then
          // its cards on their own ivory card
          <div className="flex flex-col gap-3">
            {byCategory.map((c) => (
              <section key={c.id} aria-label={titleCase(c.name)}>
                {/* the name with Quantity and Edit category beside it, stuck under the filters; a chestnut edge on top and sides hides the card scrolling under it */}
                <div className="sticky top-[calc(4rem+var(--list-bar-h,6rem))] z-10 flex items-center justify-between gap-3 bg-chestnut border-b-1 py-2 shadow-[0_-2px_0_var(--color-chestnut),-2px_0_0_var(--color-chestnut),2px_0_0_var(--color-chestnut)]">
                  <h2 className="min-w-0 truncate font-heading text-lg font-bold">{titleCase(c.name)}</h2>
                  {c.id && (
                    <div className="flex shrink-0 gap-2">
                      {/* (its box alone on a phone) */}
                      <button
                        type="button"
                        onClick={() => setQuantitiesOf({ id: c.id, name: c.name })}
                        aria-haspopup="dialog"
                        aria-label={`${t("quantity")}: ${titleCase(c.name)}`}
                        title={t("quantity")}
                        className="flex shrink-0 items-center gap-2 rounded-control border border-ivory/40 px-5 py-3 text-sm font-medium text-ivory transition-colors hover:border-ivory max-sm:px-3.5"
                      >
                        <Box className="size-4 max-sm:my-0.5" aria-hidden /> <span className="max-sm:hidden">{t("quantity")}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingCategoryId(c.id)}
                        aria-haspopup="dialog"
                        aria-label={`${tc("edit")}: ${titleCase(c.name)}`}
                        className="flex shrink-0 items-center gap-2 rounded-control border border-ivory/40 px-5 py-3 text-sm font-medium text-ivory transition-colors hover:border-ivory"
                      >
                        <Pencil className="size-4" aria-hidden /> {tc("edit")}
                      </button>
                    </div>
                  )}
                </div>
                <ul className="on-ivory grid grid-cols-2 gap-3 rounded-control mt-3 sm:grid-cols-3 lg:grid-cols-5">
                  {c.products.map((group) => (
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
              </section>
            ))}
          </div>
        )}
      </div>

      {/* a category's popup (from Edit beside its heading): its name, Active, and its sub-categories with their products */}
      <CategoryPopup category={editingCategory} onClose={() => setEditingCategoryId(null)} />
      {/* its quantities: a row for each sub-category */}
      {quantitiesOf && <CategoryQuantities category={quantitiesOf} onClose={() => setQuantitiesOf(null)} />}

      {/* a pack size's details drawer, the price card, and the new-product form */}
      {/* Edit product: Add product's own popup, filled in with the pack size */}
      <NewProductSheet
        open={!!openedPack}
        editing={opened && openedPack ? { group: opened, pack: openedPack } : undefined}
        onClose={() => setOpen(null)}
      />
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
