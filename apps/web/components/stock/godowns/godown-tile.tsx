"use client";

import Link from "~/components/ui/app-link";
import { TileArrow } from "~/components/ui/tile-arrow";
import { useTranslations } from "next-intl";

import type { RouterOutputs } from "@repo/trpc/client";

import { cn } from "~/lib/utils";

import { GODOWN_TAG } from "./godown-shell";

type GodownStock = RouterOutputs["inventory"]["stock"]["byGodown"][number];

// one godown on the Stock page, as an order tile: its name with its tags, then under a line how many items and the
// arrow. The whole tile opens the godown's own page (Edit details is there); an inactive one is dashed
export function GodownTile({ godown, isActive }: { godown: GodownStock; isActive: boolean }) {
  const t = useTranslations("stock.godowns");

  return (
    <li
      className={cn(
        "arrow-tile relative flex flex-col justify-end gap-2.5 rounded-control border p-3.5",
        isActive
          ? "on-ivory border-ivory bg-ivory text-chestnut"
          : "border-dashed border-ivory/60 text-ivory",
      )}
    >
      {/* the name (the link stretched over the tile) with its tags */}
      <span className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="font-heading text-md font-bold">
          {godown.type === "office" ? t("office") : t("godown")}
        </span>
        <Link
          href={`/stock/${godown.godownId}`}
          className="tile-link min-w-0 truncate font-heading text-xl font-bold after:absolute after:inset-0 after:rounded-control"
        >
          {godown.godownName}
        </Link>
        {godown.isMain && <span className={GODOWN_TAG}>{t("main")}</span>}
        {godown.beingCounted && <span className={GODOWN_TAG}>{t("beingCounted")}</span>}
        {!isActive && <span className={GODOWN_TAG}>{t("inactive")}</span>}
      </span>

      {/* under a line: how many items, the arrow at the right end */}
      <span
        className={cn(
          "flex min-h-9 items-center justify-between gap-3 border-t pt-2.5 text-sm",
          isActive ? "border-chestnut/15" : "border-ivory/30",
        )}
      >
        <span className="flex items-baseline gap-2">
          <span className="opacity-70">{t("itemsLabel")}</span>
          <span className="tabular font-semibold">
            {godown.productCount.toLocaleString("en-IN")}
          </span>
        </span>
        <TileArrow className="opacity-60" />
      </span>
    </li>
  );
}
