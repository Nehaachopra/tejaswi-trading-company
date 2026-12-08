"use client";

import { ArrowLeft, CircleAlert, Pencil } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { FilterPick, ListBar } from "~/components/ui/list-bar";
import { PAGE, QUIET_ON_IVORY } from "~/components/ui/page-styles";
import { Spinner } from "~/components/ui/icons/spinner";
import { packLabel, titleCase } from "~/lib/format";
import { useGodowns, useStockByGodown } from "~/providers/stock";

import { GodownInsights } from "./godown-insights";
import { GodownPopup } from "./godown-popup";
import { GodownProductCard } from "./godown-product-card";
import { GODOWN_TAG } from "./godown-shell";
import { type MoveStart, MoveStockSheet } from "./move-stock-sheet";

// /stock/<godown>: one godown, opened from its tile: ← Stock, then its name (Godown or Office before it) with its tags;
// the insights (its quantity by category) with Edit details on the right (admin); the list bar (Items and Quantity,
// then Filter and the search, as Sale orders'); then its product cards with Move, on an ivory card
export function GodownPage({ godownId, isAdmin }: { godownId: string; isAdmin: boolean }) {
  const t = useTranslations("stock.godowns");
  const tp = useTranslations("products.items");
  const tn = useTranslations("shell.nav");
  const held = useStockByGodown();
  const [editing, setEditing] = useState(false);
  const [moving, setMoving] = useState<MoveStart | null>(null);
  const cards = held.stock ?? [];
  // an inactive godown holds nothing, so it comes from the godown list: it has only Edit details
  const list = useGodowns(true);
  const off = list.godowns?.find((g) => g.id === godownId && !g.isActive);
  const godown =
    cards.find((g) => g.godownId === godownId) ??
    (off && {
      godownId: off.id,
      godownName: off.godownName,
      isMain: off.isMain,
      beingCounted: off.beingCounted,
      countingBy: off.countingBy,
      ownership: off.ownership,
      type: off.type,
      productCount: 0,
      products: [],
    });
  const products = godown?.products;

  // the filters: a category it holds, then one of that category's sub-categories
  const [category, setCategory] = useState<string | null>(null);
  const [subCategory, setSubCategory] = useState<string | null>(null);
  const categories = [...new Set((products ?? []).map((p) => p.categoryName))].sort();
  const subs = [
    ...new Set((products ?? []).filter((p) => p.categoryName === category).map((p) => p.subCategoryName)),
  ].sort();

  // what's shown: the filters, then the search (every word typed in the brand, name, category, sub-category or a pack size)
  const [typed, setTyped] = useState("");
  const shown = useMemo(() => {
    const words = typed.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (products ?? [])
      .filter((p) => category === null || p.categoryName === category)
      .filter((p) => subCategory === null || p.subCategoryName === subCategory)
      .filter((p) => {
        if (words.length === 0) return true;
        const text = [
          p.brand,
          p.name,
          p.categoryName,
          p.subCategoryName,
          ...p.packs.map((k) => packLabel(k.packSize, k.packSizeCode, k.packCount)),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return words.every((w) => text.includes(w));
      });
  }, [products, category, subCategory, typed]);

  // the bar's figures: how many pack sizes are shown, and their quantity added up
  const items = shown.reduce((n, p) => n + p.packs.length, 0);
  const quantity = shown.reduce((sum, p) => sum + p.packs.reduce((q, k) => q + k.quantity, 0), 0);
  const loading = held.loading || (list.loading && !godown);

  return (
    <main className={`${PAGE} flex flex-col gap-3 pb-16`}>
      {/* back to Stock */}
      <Link href="/stock" className="flex min-h-11 w-fit items-center gap-1.5 text-sm font-medium">
        <ArrowLeft className="size-4" aria-hidden /> {tn("stock")}
      </Link>

      {loading ? (
        <p className="mt-16 flex items-center justify-center gap-2 text-ivory/70">
          <Spinner /> {t("loading")}
        </p>
      ) : held.loadFailed || !godown ? (
        <p role="alert" className="mt-16 flex items-center justify-center gap-2">
          <CircleAlert className="size-4" aria-hidden /> {t("loadError")}
        </p>
      ) : (
        <>
        <div className="bg-ivory rounded-control flex flex-col gap-3 text-chestnut p-4">
        {/* the name, Godown or Office before it, then its tags (Main, Being counted, Inactive) */}
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="flex min-w-0 items-baseline gap-2 font-heading font-bold text-2xl">
              <span>{godown.type === "office" ? t("office") : t("godown")}</span>
              <span className="">{godown.godownName}</span>
            </h1>
            {godown.isMain && <span className={GODOWN_TAG}>{t("main")}</span>}
            {godown.beingCounted && <span className={GODOWN_TAG}>{t("beingCounted")}</span>}
            {off && <span className={GODOWN_TAG}>{t("inactive")}</span>}
          </div>

          {/* the insights on the left, Edit details on the right (under them on a phone) */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="sm:w-[30rem] sm:shrink-0">
              <GodownInsights products={godown.products} loading={false} />
            </div>
            {/* Edit details (admin): its popup also holds Make main and Mark inactive / active */}
            {isAdmin && (
              <button
                type="button"
                onClick={() => setEditing(true)}
                aria-haspopup="dialog"
                className={QUIET_ON_IVORY}
              >
                <Pencil className="size-4" aria-hidden /> {t("edit")}
              </button>
            )}
          </div>
        </div>
          

          {/* Items and Quantity, then Filter (category, its sub-category, in a popup) and the search */}
          <ListBar
            count={items}
            countLabel={t("itemsLabel")}
            stats={[
              { value: items, label: t("itemsLabel") },
              { value: quantity, label: t("quantityLabel") },
            ]}
            filters={
              <>
                <FilterPick
                  label={tp("category")}
                  allLabel={tp("allCategories")}
                  value={category}
                  options={categories.map((c) => ({ key: c, label: titleCase(c) }))}
                  onPick={(c) => {
                    setCategory(c);
                    setSubCategory(null);
                  }}
                />
                {/* its sub-categories, once a category is picked */}
                {subs.length > 0 && (
                  <FilterPick
                    label={tp("subCategory")}
                    allLabel={tp("allSubCategories")}
                    value={subCategory}
                    options={subs.map((s) => ({ key: s, label: titleCase(s) }))}
                    onPick={setSubCategory}
                  />
                )}
              </>
            }
            search={{ label: t("search"), value: typed, onChange: setTyped, maxLength: 100 }}
          />

          {/* the product cards on one ivory card, as the Products page's */}
          {godown.products.length === 0 ? (
            <p className="mt-16 text-center text-ivory/70">{t("emptyGodown")}</p>
          ) : shown.length === 0 ? (
            <p className="mt-16 text-center text-ivory/70">{t("noMatch")}</p>
          ) : (
            <ul className="on-ivory grid grid-cols-2 gap-3 rounded-control bg-ivory p-3 text-chestnut sm:grid-cols-3 lg:grid-cols-4">
              {shown.map((group) => (
                <GodownProductCard
                  key={group.key}
                  group={group}
                  canMove
                  onMove={(productId) => setMoving({ fromGodownId: godown.godownId, productId })}
                />
              ))}
            </ul>
          )}
        </>
      )}

      {/* the sheets */}
      {isAdmin && editing && <GodownPopup godownId={godownId} onClose={() => setEditing(false)} />}
      <MoveStockSheet start={moving} cards={cards} onClose={() => setMoving(null)} />
    </main>
  );
}
