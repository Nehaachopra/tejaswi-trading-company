"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";

import { cn } from "~/lib/utils";

import { PACK_TAG } from "./product-details-card";

// an order's item on the Order items stage (a dispatch's or an arrival's), laid out as a godown's tile on the Stock
// page: its pack size and category | sub-category (an older order's named product: its name too), then under a line how
// many are still to go on the left and its button on the right (Add; an arrival with no product of its size yet:
// + Brand). `off`: why it can't be added, in the button's place, the tile greyed out
export function OrderItemTile({
  size,
  name = null,
  under,
  remaining,
  off = null,
  actionLabel,
  onAction,
}: {
  size: string;
  name?: string | null;
  under: string;
  remaining: number;
  off?: string | null;
  actionLabel: string;
  onAction: () => void;
}) {
  const t = useTranslations("transactions.sale");
  return (
    <li
      className={cn(
        // as a pending order's card on the Orders page: the zigzag teeth along its bottom
        "order-item-ticket ticket-bottom flex min-w-0 flex-col justify-end gap-2.5 rounded-control p-3.5",
        off && "opacity-55",
      )}
    >
      {/* the pack size, and under it category | sub-category as an order's card names who it's with (a named
          product's name under that, muted) */}
      <span className="flex min-w-0 flex-col items-start gap-2">
        <span className={PACK_TAG}>{size}</span>
        <span className="flex w-full min-w-0 flex-col gap-0.5">
          <span className="truncate text-base font-bold" title={under}>
            {under}
          </span>
          {name && <span className="truncate text-xs opacity-70">{name}</span>}
        </span>
      </span>

      {/* under a line: how many are still to go, and Add at the right end */}
      <span className="flex min-h-9 items-center justify-between gap-3 border-t border-chestnut/15 pt-2.5 text-sm">
        <span className="flex items-baseline gap-2">
          <span className="opacity-70">{t("packBar.remaining")}</span>
          <span className="tabular font-semibold">{remaining.toLocaleString("en-IN")}</span>
        </span>
        {off ? (
          <span className="text-xs font-semibold opacity-70">{off}</span>
        ) : (
          <button
            type="button"
            onClick={onAction}
            aria-label={`${actionLabel}: ${name ?? ""} ${under} ${size}`}
            className="flex min-h-9 shrink-0 items-center gap-1.5 rounded-control border border-chestnut/35 bg-ivory px-3 text-xs font-semibold hover:bg-ivory/80"
          >
            <Plus className="size-4" aria-hidden /> {actionLabel}
          </button>
        )}
      </span>
    </li>
  );
}
