"use client";

import { CircleAlert, ClipboardCheck, History, Plus } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { FilterPickRow, FilterSwitchRow, ListBar } from "~/components/ui/list-bar";
import { ADD_BUTTON, PAGE, QUIET_BUTTON } from "~/components/ui/page-styles";
import { Spinner } from "~/components/ui/icons/spinner";
import { cn } from "~/lib/utils";
import { useGodowns, useStockByGodown } from "~/providers/stock";

import { productTitle } from "../../product/products/product-tile";
import { GodownPopup } from "./godown-popup";
import { GodownTile } from "./godown-tile";
import { StockInsights } from "./stock-insights";

// /stock: the insights across every godown, then + Add godown (admin), See moves (its own page) and Stock count; filters under the
// header (a godown, Show inactive for the admin, a search of the items); then a tile per godown, as Orders' tiles: its
// name and tags, how many items and the arrow; the tile opens the godown's own page (Edit details there)
export function GodownsBoard({ isAdmin }: { isAdmin: boolean }) {
  const t = useTranslations("stock.godowns");
  const held = useStockByGodown();
  const [showInactive, setShowInactive] = useState(false);
  const [godownPick, setGodownPick] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const read = useGodowns(showInactive);

  // the open sheet
  const [adding, setAdding] = useState(false);

  // inactive godowns hold nothing, so they come from the godown list with an empty card
  const inactive = (read.godowns ?? [])
    .filter((g) => !g.isActive)
    .map((g) => ({
      godownId: g.id,
      godownName: g.godownName,
      isMain: g.isMain,
      beingCounted: g.beingCounted,
      countingBy: g.countingBy,
      ownership: g.ownership,
      type: g.type,
      productCount: 0,
      products: [],
    }));
  const cards = held.stock ?? [];

  // what's shown: the picked godown (or all), most items first (inactive ones last), and with a search only the
  // godowns holding a matching item, with just those items
  const query = search.trim().toLowerCase();
  const matches = (g: (typeof cards)[number]) =>
    query === ""
      ? g.products
      : g.products.filter((p) =>
          [productTitle(p), p.categoryName, p.subCategoryName].some((v) =>
            v.toLowerCase().includes(query),
          ),
        );
  const byItems = (a: (typeof cards)[number], b: (typeof cards)[number]) =>
    b.productCount - a.productCount || a.godownName.localeCompare(b.godownName);
  const shown = [
    ...[...cards].sort(byItems).map((g) => ({ g, isActive: true })),
    ...(showInactive ? inactive.map((g) => ({ g, isActive: false })) : []),
  ]
    .filter(({ g }) => godownPick === null || g.godownId === godownPick)
    .map((c) => ({ ...c, products: matches(c.g) }))
    .filter((c) => query === "" || c.products.length > 0);
  const godownOptions = [...cards, ...(showInactive ? inactive : [])].map((g) => ({
    key: g.godownId,
    label: g.godownName,
  }));

  // hiding the inactive godowns lets go of a picked inactive one
  function toggleInactive() {
    if (showInactive && inactive.some((g) => g.godownId === godownPick)) setGodownPick(null);
    setShowInactive((v) => !v);
  }

  return (
    <main className={`${PAGE} pb-16`}>
      {/* the page's name, for screen readers only */}
      <h1 className="sr-only">{t("title")}</h1>

      {/* the insights with the actions beside them (under them on a phone), in History's narrower column, centred */}
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 sm:flex-row">
        {/* the insights across every godown, a phone's width on every screen */}
        {!held.loadFailed && (
          <div className="sm:w-[26.25rem] sm:shrink-0">
            <StockInsights stock={cards} loading={held.loading} />
          </div>
        )}

        {/* + Add godown (admin), then Stock count (ivory too), then See moves, each on its own line; one column beside
            the insights from sm (the insights keep their own height) */}
        <div className="flex flex-col gap-2 sm:flex-1">
          {isAdmin && (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className={cn(ADD_BUTTON, "sm:w-full")}
            >
              <Plus className="size-5" aria-hidden /> {t("add")}
            </button>
          )}
          {/* Stock count under + Add godown, ivory as it is; See moves under it */}
          <Link href="/stock/count" className={cn(ADD_BUTTON, "sm:w-full")}>
            <ClipboardCheck className="size-5" aria-hidden /> {t("stockCount")}
          </Link>
          <Link href="/stock/moves" className={cn(QUIET_BUTTON, "sm:w-full")}>
            <History className="size-4" aria-hidden /> {t("seeMoves")}
          </Link>
        </div>
      </div>

      {/* how many godowns are listed, then Filter (a godown, and Show inactive for the admin, in a popup) and the search
          of the items */}
      <ListBar
        count={held.loading ? null : shown.length}
        countLabel={t("countLabel", { count: shown.length })}
        setCount={(godownPick ? 1 : 0) + (showInactive ? 1 : 0)}
        onClear={() => {
          setGodownPick(null);
          setShowInactive(false);
        }}
        showLabel={t("showCount", { count: shown.length })}
        filters={
          <>
            <FilterPickRow
              label={t("godown")}
              allLabel={t("allGodowns")}
              value={godownPick}
              options={godownOptions}
              onPick={setGodownPick}
            />
            {isAdmin && (
              <FilterSwitchRow
                label={t("showInactive")}
                on={showInactive}
                onFlip={() => toggleInactive()}
              />
            )}
          </>
        }
        search={{ label: t("search"), value: search, onChange: setSearch }}
      />

      {/* the godown tiles */}
      {held.loading ? (
        <p className="mt-16 flex items-center justify-center gap-2 text-ivory/70">
          <Spinner /> {t("loading")}
        </p>
      ) : held.loadFailed ? (
        <p role="alert" className="mt-16 flex items-center justify-center gap-2">
          <CircleAlert className="size-4" aria-hidden /> {t("loadError")}
        </p>
      ) : cards.length + inactive.length === 0 ? (
        <p className="mt-16 text-center text-ivory/70">{isAdmin ? t("emptyAdmin") : t("empty")}</p>
      ) : shown.length === 0 ? (
        <p className="mt-16 text-center text-ivory/70">{t("noMatch")}</p>
      ) : (
        // the godown tiles, in the same narrower column as History's list; a search leaves the godowns holding a match
        <ul className="mx-auto mt-4 grid w-full max-w-2xl gap-3 sm:grid-cols-2">
          {shown.map(({ g, isActive }) => (
            <GodownTile key={g.godownId} godown={g} isActive={isActive} />
          ))}
        </ul>
      )}

      {/* the sheet */}
      {isAdmin && adding && <GodownPopup onClose={() => setAdding(false)} />}
    </main>
  );
}
