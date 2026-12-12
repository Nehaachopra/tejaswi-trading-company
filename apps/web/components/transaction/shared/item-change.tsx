"use client";

import { UserRound } from "lucide-react";
import { useTranslations } from "next-intl";

// an order's item as the popups name it: the category (small), then the sub-category and pack size side by side (and the
// brand, when it has one)
export function ItemName({
  names,
}: {
  names: { category: string; sub: string; brand: string; pack: string };
}) {
  return (
    <span className="flex min-w-0 flex-col gap-1">
      <span className="truncate text-xs opacity-70">{names.category}</span>
      <span className="flex min-w-0 flex-wrap gap-x-3 font-semibold">
        <span className="min-w-0 truncate">{names.sub}</span>
        {names.brand && <span className="min-w-0 truncate">{names.brand}</span>}
        <span className="tabular shrink-0">{names.pack}</span>
      </span>
    </span>
  );
}

// a quantity as the popups write it ("× 20"), the one before struck through beside it when it changed
export function Packs({ was, now }: { was?: number | null; now: number }) {
  const n = (v: number) => `× ${v.toLocaleString("en-IN")}`;
  return (
    <span className="tabular flex shrink-0 items-baseline gap-2 text-base">
      {was != null && was !== now && <s className="opacity-60">{n(was)}</s>}
      <b>{n(now)}</b>
    </span>
  );
}

// who changed an item, and under it what they did on the left (added or removed the item, or updated its quantity)
// and on the right the quantity before struck through (none on one they added) and the new one (0 when
// they took it off)
export function WhatChanged({
  who,
  was,
  now,
}: {
  who: string;
  was: number | null;
  now: number | null;
}) {
  const t = useTranslations("orders.parallel");
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-1">
      <span className="flex min-w-0 items-center gap-1.5 text-base font-bold">
        <UserRound className="size-4 shrink-0" aria-hidden />
        <span className="truncate">{who}</span>
      </span>
      <span className="flex items-baseline justify-between gap-4">
        <span>{t(was === null ? "addedItem" : now === null ? "removedItem" : "updatedQuantity")}</span>
        <Packs was={was} now={now ?? 0} />
      </span>
    </span>
  );
}
