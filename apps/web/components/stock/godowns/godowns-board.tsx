"use client";

import { CircleAlert, ClipboardCheck, History, Plus } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { FilterMenu } from "~/components/ui/filter-menu";
import { FilterSearch } from "~/components/ui/filter-search";
import { ADD_BUTTON, FILTER_BAR, PAGE, QUIET_BUTTON } from "~/components/ui/page-styles";
import { Spinner } from "~/components/ui/icons/spinner";
import { toast } from "~/components/ui/toast";
import { cn } from "~/lib/utils";
import { useGodownActions, useGodowns, useStockByGodown } from "~/providers/stock";

import { chip } from "../../product/row-styles";
import { productTitle } from "../../product/products/product-tile";
import { AddGodownSheet } from "./add-godown-sheet";
import { EditGodownSheet } from "./edit-godown-sheet";
import { GodownCard } from "./godown-card";
import { type MoveStart, MoveStockSheet } from "./move-stock-sheet";
import { MovesSheet } from "./moves-sheet";
import { StockInsights } from "./stock-insights";

type Sort = "fewest";

// /stock: the insights across every godown, then + Add godown (admin), See moves and Stock count; filters under the header (a godown,
// Show inactive for the admin, most or fewest items first, a search of the items); then a card per godown with the
// products it holds, each product's Move for everyone, Edit, Make main and Mark inactive for the admin
export function GodownsBoard({ isAdmin }: { isAdmin: boolean }) {
  const t = useTranslations("stock.godowns");
  const tf = useTranslations("stock.form");
  const held = useStockByGodown();
  const [showInactive, setShowInactive] = useState(false);
  const [godownPick, setGodownPick] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort | null>(null);
  const [search, setSearch] = useState("");
  const read = useGodowns(showInactive);
  const { setActive, makeMain, refreshGodowns } = useGodownActions();

  // the open sheets
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [moving, setMoving] = useState<MoveStart | null>(null);
  const [history, setHistory] = useState(false);

  // inactive godowns hold nothing, so they come from the godown list with an empty card
  const inactive = (read.godowns ?? [])
    .filter((g) => !g.isActive)
    .map((g) => ({
      godownId: g.id,
      godownName: g.godownName,
      isMain: g.isMain,
      beingCounted: g.beingCounted,
      ownership: g.ownership,
      productCount: 0,
      products: [],
    }));
  const cards = held.stock ?? [];

  // what's shown: the picked godown (or all), most or fewest items first (inactive ones last), and with a search only the
  // godowns holding a matching item, with just those items
  const query = search.trim().toLowerCase();
  const matches = (g: (typeof cards)[number]) =>
    query === ""
      ? g.products
      : g.products.filter((p) => [productTitle(p), p.categoryName, p.subCategoryName].some((v) => v.toLowerCase().includes(query)));
  const byItems = (a: (typeof cards)[number], b: (typeof cards)[number]) =>
    (sort === "fewest" ? a.productCount - b.productCount : b.productCount - a.productCount) || a.godownName.localeCompare(b.godownName);
  const shown = [
    ...[...cards].sort(byItems).map((g) => ({ g, isActive: true })),
    ...(showInactive ? inactive.map((g) => ({ g, isActive: false })) : []),
  ]
    .filter(({ g }) => godownPick === null || g.godownId === godownPick)
    .map((c) => ({ ...c, products: matches(c.g) }))
    .filter((c) => query === "" || c.products.length > 0);
  const godownOptions = [...cards, ...(showInactive ? inactive : [])].map((g) => ({ key: g.godownId, label: g.godownName }));

  // hiding the inactive godowns lets go of a picked inactive one
  function toggleInactive() {
    if (showInactive && inactive.some((g) => g.godownId === godownPick)) setGodownPick(null);
    setShowInactive((v) => !v);
  }

  // mark a godown inactive or active again
  async function toggleActive(godownId: string, name: string, makeActive: boolean) {
    try {
      await setActive.mutateAsync({ id: godownId, isActive: makeActive });
      toast.success(t(makeActive ? "toast.reactivated" : "toast.deactivated", { name }));
      refreshGodowns();
    } catch (err) {
      const code = (err as { data?: { code?: string } })?.data?.code;
      const key =
        code === "PRECONDITION_FAILED"
          ? "hasProducts"
          : code === "CONFLICT"
            ? "counting"
            : code === undefined
              ? "network"
              : "failed";
      toast.error(tf(`errors.${key}`));
    }
  }

  // the main godown moves to this one
  async function moveMain(godownId: string, name: string) {
    try {
      await makeMain.mutateAsync({ id: godownId });
      toast.success(t("toast.madeMain", { name }));
      refreshGodowns();
    } catch (err) {
      toast.error(tf(`errors.${(err as { data?: { code?: string } })?.data?.code === undefined ? "network" : "failed"}`));
    }
  }

  return (
    <main className={`${PAGE} pb-16`}>
      {/* the page's name, for screen readers only */}
      <h1 className="sr-only">{t("title")}</h1>

      {/* the insights with the actions beside them (under them on a phone), in History's narrower column, centred */}
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 sm:flex-row sm:items-start">
        {/* the insights across every godown, a phone's width on every screen */}
        {!held.loadFailed && (
          <div className="sm:w-[26.25rem] sm:shrink-0">
            <StockInsights stock={cards} loading={held.loading} />
          </div>
        )}

        {/* + Add godown (admin) on its own line on a phone, See moves and Stock count side by side under it; one
            column beside the insights from sm */}
        <div className="flex flex-col gap-2 sm:flex-1">
          {isAdmin && (
            <button type="button" onClick={() => setAdding(true)} className={cn(ADD_BUTTON, "sm:w-full")}>
              <Plus className="size-5" aria-hidden /> {t("add")}
            </button>
          )}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-1">
            <button type="button" onClick={() => setHistory(true)} className={cn(QUIET_BUTTON, "sm:w-full")}>
              <History className="size-4" aria-hidden /> {t("seeMoves")}
            </button>
            <Link href="/stock/count" className={cn(QUIET_BUTTON, "sm:w-full")}>
              <ClipboardCheck className="size-4" aria-hidden /> {t("stockCount")}
            </Link>
          </div>
        </div>
      </div>

      {/* the filters, under the header while the list scrolls; on a phone they scroll sideways */}
      <div className={`mt-3 ${FILTER_BAR}`}>
        <div className="mx-auto flex w-full max-w-2xl flex-nowrap items-center gap-2 overflow-x-auto scrollbar-none">
          <FilterMenu label={t("godown")} allLabel={t("allGodowns")} value={godownPick} options={godownOptions} onPick={setGodownPick} />
          {isAdmin && (
            <button type="button" aria-pressed={showInactive} onClick={toggleInactive} className={`shrink-0 ${chip(showInactive)}`}>
              {t("showInactive")}
            </button>
          )}
          <FilterMenu
            label={t("sort")}
            allLabel={t("mostItems")}
            value={sort}
            options={[{ key: "fewest" as const, label: t("fewestItems") }]}
            onPick={setSort}
          />
          <FilterSearch label={t("search")} value={search} onChange={setSearch} />
        </div>
      </div>

      {/* the godown cards */}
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
        // the godown cards, in the same narrower column as History's list
        <div className="mx-auto mt-4 flex w-full max-w-2xl flex-col gap-3">
          {shown.map(({ g, isActive, products }) => (
            <GodownCard
              key={g.godownId}
              godown={g}
              shown={products}
              isActive={isActive}
              isAdmin={isAdmin}
              onEdit={() => setEditing(g.godownId)}
              onToggleActive={() => void toggleActive(g.godownId, g.godownName, !isActive)}
              onMakeMain={() => void moveMain(g.godownId, g.godownName)}
              onMove={(productId) => setMoving({ fromGodownId: g.godownId, productId })}
            />
          ))}
        </div>
      )}

      {/* the sheets */}
      {isAdmin && <AddGodownSheet open={adding} onClose={() => setAdding(false)} />}
      {isAdmin && <EditGodownSheet godownId={editing} onClose={() => setEditing(null)} />}
      <MoveStockSheet start={moving} cards={cards} onClose={() => setMoving(null)} />
      <MovesSheet
        open={history}
        godowns={cards.map((c) => ({ id: c.godownId, name: c.godownName }))}
        onClose={() => setHistory(false)}
      />
    </main>
  );
}
