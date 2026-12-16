"use client";

import { Check } from "lucide-react";
import Link from "~/components/ui/app-link";
import { TileArrow } from "~/components/ui/tile-arrow";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import type { RouterOutputs } from "@repo/trpc/client";

import { GlowDot, PENDING_TONE } from "~/components/ui/glow-dot";
import { cn } from "~/lib/utils";

import { GODOWN_TAG } from "../../godowns/godown-shell";

type TakeGodown = RouterOutputs["inventory"]["stockCount"]["take"]["godowns"][number];

// a godown being counted that has gone an hour with no count typed: paused (unlocked, its counts kept till someone
// keeps or resets them). Checked again when its hour runs out and whenever the page comes back into view
export function useIsPaused(lockedUntil: Date | string | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!lockedUntil) return;
    const tick = () => setNow(Date.now());
    const left = new Date(lockedUntil).getTime() - Date.now();
    const timer = left > 0 ? setTimeout(tick, left + 500) : undefined;
    const onShow = () => document.visibilityState === "visible" && tick();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [lockedUntil]);
  return !!lockedUntil && new Date(lockedUntil).getTime() <= now;
}

// a godown's count status, where the Stock page's card has Edit, as plain words: a glowing dot and Counting once its
// first count is typed (a still grey dot and Paused after an hour with none); once submitted, ✓ Counted in green, or red while a mismatch waits to be resolved; nothing before any count
export function CountStatus({
  status,
  mismatched,
  lockedUntil,
}: {
  status: TakeGodown["status"];
  mismatched: boolean;
  lockedUntil: Date | string | null;
}) {
  const t = useTranslations("stock.count.take");
  const paused = useIsPaused(status === "counting" ? lockedUntil : null);
  if (paused)
    return (
      <span className="inline-flex items-center gap-2 text-sm font-semibold text-chestnut/70">
        <span className="inline-flex size-2.5 rounded-full bg-chestnut/40" aria-hidden />
        {t("statusPaused")}
      </span>
    );
  // counting: the glowing dot and the words in amber, as an order pending has
  if (status === "counting")
    return (
      <span className={cn("inline-flex items-center gap-2 text-sm font-semibold", PENDING_TONE)}>
        <GlowDot />
        {t("statusCounting")}
      </span>
    );
  if (status !== "submitted") return null;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-sm font-semibold",
        mismatched ? "text-danger" : "text-success",
      )}
    >
      <Check className="size-4" aria-hidden />
      {t("statusCounted")}
    </span>
  );
}

// one godown to count, as the Stock page's godown tile: its count status on a row above, Godown/Office and its name
// with its Main tag, then under a line how many items (no quantity: the count is blind) and the arrow. The whole tile opens the
// godown's own counting page
export function TakeGodownCard({ godown }: { godown: TakeGodown }) {
  const tg = useTranslations("stock.godowns");
  return (
    <li className="arrow-tile on-ivory relative flex flex-col justify-end gap-2.5 rounded-control border border-ivory bg-ivory p-3.5 text-chestnut">
      {/* its count status on its own row above the name, at the right, as an order tile's status */}
      {godown.status !== "not_started" && (
        <span className="flex justify-end">
          <CountStatus
            status={godown.status}
            mismatched={godown.mismatched}
            lockedUntil={godown.lockedUntil}
          />
        </span>
      )}

      {/* the name (the link stretched over the tile) with its tags */}
      <span className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="font-heading text-md font-bold">
          {godown.type === "office" ? tg("office") : tg("godown")}
        </span>
        <Link
          href={`/stock/count/take/${godown.godownId}`}
          className="tile-link min-w-0 truncate font-heading text-xl font-bold after:absolute after:inset-0 after:rounded-control"
        >
          {godown.godownName}
        </Link>
        {godown.isMain && <span className={GODOWN_TAG}>{tg("main")}</span>}
      </span>

      {/* under a line: how many items, the arrow at the right end */}
      <span className="flex min-h-9 items-center justify-between gap-3 border-t border-chestnut/15 pt-2.5 text-sm">
        <span className="flex items-baseline gap-2">
          <span className="opacity-70">{tg("itemsLabel")}</span>
          <span className="tabular font-semibold">{godown.items.toLocaleString("en-IN")}</span>
        </span>
        <TileArrow className="opacity-60" />
      </span>
    </li>
  );
}
