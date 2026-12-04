"use client";

import { CircleAlert, History, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { ADD_BUTTON, FILTER_BAR_UNDER_TABS, PAGE } from "~/components/ui/page-styles";
import { Spinner } from "~/components/ui/icons/spinner";
import { toast } from "~/components/ui/toast";
import { useGodownActions, useGodowns, useStockByGodown } from "~/providers/stock";

import { chip } from "../../product/row-styles";
import { StockTabs } from "../stock-tabs";
import { AddGodownSheet } from "./add-godown-sheet";
import { EditGodownSheet } from "./edit-godown-sheet";
import { GodownCard } from "./godown-card";
import { type MoveStart, MoveStockSheet } from "./move-stock-sheet";
import { MovesSheet } from "./moves-sheet";

const outline = `flex items-center gap-1.5 ${chip(false)}`;

// /stock, the Godowns tab: a card per godown with the products it holds; Moves (and each product's Move) for
// everyone, Add godown, Edit and Mark inactive for the admin
export function GodownsBoard({ isAdmin }: { isAdmin: boolean }) {
  const t = useTranslations("stock.godowns");
  const tf = useTranslations("stock.form");
  const held = useStockByGodown();
  const [showInactive, setShowInactive] = useState(false);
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
      {/* the page's name, for screen readers only: the tabs say it visually */}
      <h1 className="sr-only">{t("title")}</h1>

      {/* Godowns · Stock count */}
      <StockTabs />

      {/* Add godown (admin) */}
      {isAdmin && (
        <button type="button" onClick={() => setAdding(true)} className={`mt-6 ${ADD_BUTTON}`}>
          <Plus className="size-5" aria-hidden /> {t("add")}
        </button>
      )}

      {/* Moves, and Show inactive for the admin, under the tabs while the list scrolls */}
      <div className={`mt-3 ${FILTER_BAR_UNDER_TABS}`}>
        <button type="button" onClick={() => setHistory(true)} className={outline}>
          <History className="size-4" aria-hidden /> {t("moves")}
        </button>
        {isAdmin && (
          <button
            type="button"
            aria-pressed={showInactive}
            onClick={() => setShowInactive((v) => !v)}
            className={chip(showInactive)}
          >
            {t("showInactive")}
          </button>
        )}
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
      ) : (
        <div className="mt-4 flex flex-col gap-3">
          {cards.map((g) => (
            <GodownCard
              key={g.godownId}
              godown={g}
              isActive
              isAdmin={isAdmin}
              onEdit={() => setEditing(g.godownId)}
              onToggleActive={() => void toggleActive(g.godownId, g.godownName, false)}
              onMakeMain={() => void moveMain(g.godownId, g.godownName)}
              onMove={(productId) => setMoving({ fromGodownId: g.godownId, productId })}
            />
          ))}
          {showInactive &&
            inactive.map((g) => (
              <GodownCard
                key={g.godownId}
                godown={g}
                isActive={false}
                isAdmin={isAdmin}
                onEdit={() => setEditing(g.godownId)}
                onToggleActive={() => void toggleActive(g.godownId, g.godownName, true)}
                onMakeMain={() => undefined}
                onMove={() => undefined}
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
