"use client";

import { ChevronDown } from "lucide-react";

import { ICON_BUTTON } from "~/components/ui/page-styles";
import { cn } from "~/lib/utils";

import { type OrderRow, useSaleOrder } from "./state";

// a row folded: the category on the left with New on the right (an item added on this order, not stocked yet); under it the
// sub-category with the pack size on the left, and "× quantity" with the arrow that opens it on the right (red edge when
// something in it is missing, after Next)
export function FoldedRow({ row, i }: { row: OrderRow; i: number }) {
  const { t, namesOf, openRow, problems, tried, isNew } = useSaleOrder();
  const bad = tried && Object.values(problems[i]!).some(Boolean);
  const names = namesOf(row);
  const { sub, pack } = names;
  return (
    <div
      className={cn(
        "flex flex-col gap-0.5 rounded-control py-2 pl-3 pr-1 shadow-[0_0_5px_0]",
        bad ? "shadow-danger/80" : "shadow-chestnut/25",
      )}
    >
      {/* the category, and New on the right */}
      <span className="flex min-h-6 items-center justify-between gap-2 pr-2">
        <span className="min-w-0 truncate text-xs opacity-70">{names.category}</span>
        {isNew(row) && (
          <span className="shrink-0 rounded-full border border-chestnut/40 px-2 py-px text-xs font-semibold">
            {t("rows.new")}
          </span>
        )}
      </span>
      {/* the sub-category and pack size; on the right the quantity and the arrow */}
      <span className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 flex-wrap gap-x-3 font-semibold">
          <span className="min-w-0 truncate">{sub}</span>
          <span className="tabular shrink-0">{pack}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1">
          <span className="tabular font-semibold">× {(Number(row.quantity) || 0).toLocaleString("en-IN")}</span>
          <button
            type="button"
            onClick={() => openRow(row.key)}
            aria-label={t("rows.open", { name: `${sub} ${pack}` })}
            className={cn(ICON_BUTTON, "size-11")}
          >
            <ChevronDown className="size-5" aria-hidden />
          </button>
        </span>
      </span>
    </div>
  );
}
