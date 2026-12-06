"use client";

import { Building2, Check, ChevronRight, Warehouse } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import type { RouterOutputs } from "@repo/trpc/client";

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
  // counting: a softly glowing dot before the words (still for anyone who turns motion off)
  if (status === "counting")
    return (
      <span className="inline-flex items-center gap-2 text-sm font-semibold">
        <span className="relative flex size-2.5" aria-hidden>
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60 motion-reduce:animate-none" />
          <span className="relative inline-flex size-2.5 rounded-full bg-success" />
        </span>
        {t("statusCounting")}
      </span>
    );
  if (status !== "submitted") return null;
  return (
    <span className={cn("inline-flex items-center gap-1 text-sm font-semibold", mismatched ? "text-danger" : "text-success")}>
      <Check className="size-4" aria-hidden />
      {t("statusCounted")}
    </span>
  );
}

// before a godown's name (names are often numbers): a warehouse, or a building for an office
export function GodownIcon({ type }: { type: TakeGodown["type"] }) {
  const Icon = type === "office" ? Building2 : Warehouse;
  // (nudged down: the heading font's figures sit low in their line, so a centred icon looks high beside them)
  return <Icon className="size-4 shrink-0 translate-y-0.5" aria-hidden />;
}

// a godown's or office's tags, as on the Stock page
export function GodownTags({ godown }: { godown: Pick<TakeGodown, "isMain" | "type"> }) {
  const tg = useTranslations("stock.godowns");
  return (
    <>
      {godown.isMain && <span className={GODOWN_TAG}>{tg("main")}</span>}
      {godown.type === "office" && <span className={GODOWN_TAG}>{tg("office")}</span>}
    </>
  );
}

// one godown to count, a row in today's card laid out as the Stock page card's header: its name and tags, how many
// items (no quantity: the count is blind) with its count status where Edit sits there; the icon before the name, the arrow on the right;
// tapping it opens the godown's own counting page
export function TakeGodownCard({ godown }: { godown: TakeGodown }) {
  const tg = useTranslations("stock.godowns");
  return (
    <Link
      href={`/stock/count/take/${godown.godownId}`}
      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 border-t border-chestnut/15 py-3 pl-4 pr-3 hover:bg-chestnut/[0.04]"
    >
      <span className="flex flex-wrap items-center gap-2">
        <h2 className="flex min-w-0 items-center gap-2 font-heading text-xl font-bold leading-7">
          <GodownIcon type={godown.type} />
          <span className="truncate">{godown.godownName}</span>
        </h2>
        <GodownTags godown={godown} />
      </span>
      <ChevronRight className="size-5 justify-self-end" aria-hidden />
      <span className="text-sm">
        <b className="tabular">{godown.items.toLocaleString("en-IN")}</b>{" "}
        {tg("items", { count: godown.items })}
      </span>
      <span className="justify-self-end">
        <CountStatus status={godown.status} mismatched={godown.mismatched} lockedUntil={godown.lockedUntil} />
      </span>
    </Link>
  );
}
