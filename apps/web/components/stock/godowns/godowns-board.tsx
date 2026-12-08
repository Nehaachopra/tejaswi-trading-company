"use client";

import { CircleAlert, ClipboardCheck, History, Plus } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { FilterPick, FilterToggle, ListBar } from "~/components/ui/list-bar";
import { PageHead } from "~/components/ui/page-head";
import { MAIN_ON_IVORY, PAGE, QUIET_ON_IVORY } from "~/components/ui/page-styles";
import { Spinner } from "~/components/ui/icons/spinner";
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
    <main className={`${PAGE} pb-16 flex flex-col gap-3`}>
      {/* the page's name, for screen readers only */}
      <h1 className="sr-only">{t("title")}</h1>

      {/* the head on an ivory card, as a godown's page: the insights with the actions beside them (under them on a phone) */}
      <PageHead>
      <div className="flex w-full flex-col gap-3 sm:flex-row">
        {/* the insights across every godown, a phone's width on every screen */}
        {!held.loadFailed && (
          <div className="sm:w-[30rem] sm:shrink-0">
            <StockInsights stock={cards} loading={held.loading} />
          </div>
        )}

        {/* + Add godown (admin), then Stock count (ivory too), then See moves, each on its own line; one column beside
            the insights from sm (the insights keep their own height) */}
        <div className="flex flex-row gap-3 items-start flex-wrap flex-1">
          {isAdmin && (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className={MAIN_ON_IVORY}
            >
              <Plus className="size-5" aria-hidden /> {t("add")}
            </button>
          )}
          {/* Stock count beside + Add godown, chestnut as it is; See moves after them */}
          <Link href="/stock/count" className={MAIN_ON_IVORY}>
            <ClipboardCheck className="size-5" aria-hidden /> {t("stockCount")}
          </Link>
          <Link href="/stock/moves" className={QUIET_ON_IVORY}>
            <History className="size-4" aria-hidden /> {t("seeMoves")}
          </Link>
        </div>
      </div>
      </PageHead>

      {/* how many godowns are listed, then the filters (a godown, and Show inactive for the admin) and the search of
          the items */}
      <ListBar
        count={held.loading ? null : shown.length}
        countLabel={t("countLabel", { count: shown.length })}
        filters={
          <>
            <FilterPick
              label={t("godown")}
              allLabel={t("allGodowns")}
              value={godownPick}
              options={godownOptions}
              onPick={setGodownPick}
            />
            {isAdmin && (
              <FilterToggle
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
        <ul className="mx-auto grid w-full gap-3 sm:grid-cols-3">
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
