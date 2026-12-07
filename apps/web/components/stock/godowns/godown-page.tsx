"use client";

import { ArrowLeft, CircleAlert } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { PAGE } from "~/components/ui/page-styles";
import { Spinner } from "~/components/ui/icons/spinner";
import { useGodowns, useStockByGodown } from "~/providers/stock";

import { GodownCard } from "./godown-card";
import { GodownPopup } from "./godown-popup";
import { type MoveStart, MoveStockSheet } from "./move-stock-sheet";

// /stock/<godown>: one godown, opened from its tile: ← Stock on top, then its card (the name and tags, then its
// stats, stuck under the page header till its last product row) with the product cards and their Move
export function GodownPage({ godownId, isAdmin }: { godownId: string; isAdmin: boolean }) {
  const t = useTranslations("stock.godowns");
  const tn = useTranslations("shell.nav");
  const held = useStockByGodown();
  const [editing, setEditing] = useState(false);
  const [moving, setMoving] = useState<MoveStart | null>(null);
  const cards = held.stock ?? [];
  // an inactive godown holds nothing, so it comes from the godown list: its card has only Edit details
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

  return (
    <main className={`${PAGE} pb-16`}>
      <h1 className="sr-only">{godown?.godownName ?? t("title")}</h1>

      {/* the godown, in History's column, Back starting where it starts */}
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-2">
        <Link
          href="/stock"
          className="flex min-h-11 w-fit items-center gap-1.5 text-sm font-medium"
        >
          <ArrowLeft className="size-4" aria-hidden /> {tn("stock")}
        </Link>

        {held.loading || (list.loading && !godown) ? (
          <p className="mt-16 flex items-center justify-center gap-2 text-ivory/70">
            <Spinner /> {t("loading")}
          </p>
        ) : held.loadFailed || !godown ? (
          <p role="alert" className="mt-16 flex items-center justify-center gap-2">
            <CircleAlert className="size-4" aria-hidden /> {t("loadError")}
          </p>
        ) : (
          <GodownCard
            godown={godown}
            shown={godown.products}
            isActive={!off}
            isAdmin={isAdmin}
            onEdit={() => setEditing(true)}
            onMove={(productId) => setMoving({ fromGodownId: godown.godownId, productId })}
          />
        )}
      </div>

      {/* the sheets */}
      {isAdmin && editing && <GodownPopup godownId={godownId} onClose={() => setEditing(false)} />}
      <MoveStockSheet start={moving} cards={cards} onClose={() => setMoving(null)} />
    </main>
  );
}
