import { Plus } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "~/lib/utils";

import { PACK_TAG } from "./product-details-card";

// an order's item with no product of its own, laid out as a product's card: the pack size, the category | sub-category,
// an empty photo, and its button (a dispatch: Add; an arrival: + Brand). `off`: why it can't be added, greyed out
export function PlainTile({
  size,
  name = null,
  under,
  strip,
  off = null,
  actionLabel,
  onAction,
  phoneShort = false,
}: {
  size: string;
  name?: string | null;
  under: string;
  // under the photo, as a product's card has it (an arrival: how many packs are left)
  strip?: ReactNode;
  off?: string | null;
  actionLabel: string;
  onAction: () => void;
  // a shorter photo and tighter edges on a phone, beside cards that are so
  phoneShort?: boolean;
}) {
  return (
    <li
      className={cn(
        "flex min-w-0 flex-col gap-2 rounded-control border border-chestnut/15 p-3.5",
        phoneShort && "max-sm:p-2.5",
        off && "opacity-55",
      )}
    >
      <span className={PACK_TAG}>{size}</span>
      <div className="min-w-0">
        {name && <p className="truncate font-heading text-base font-bold leading-6">{name}</p>}
        <p className="truncate text-xs opacity-70" title={under}>
          {under}
        </p>
      </div>
      <div aria-hidden className={cn("aspect-square w-full rounded-control bg-current/6", phoneShort && "max-sm:h-24 max-sm:aspect-auto!")} />
      <div className="mt-auto flex flex-col items-center justify-center gap-2">
        {strip && <div className="tabular flex w-full items-baseline justify-center gap-1 truncate">{strip}</div>}
        {off ? (
          <span className="flex min-h-9 items-center text-xs font-semibold opacity-70">{off}</span>
        ) : (
          <button
            type="button"
            onClick={onAction}
            aria-label={`${actionLabel}: ${under} ${size}`}
            className="flex w-full items-center justify-center gap-2 rounded-control border border-chestnut/35 p-2 text-xs font-semibold hover:bg-chestnut/[0.06]"
          >
            <Plus className="size-4.5" aria-hidden /> {actionLabel}
          </button>
        )}
      </div>
    </li>
  );
}
