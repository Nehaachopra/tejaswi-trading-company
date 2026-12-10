"use client";

import { ChevronDown } from "lucide-react";

import { ICON_BUTTON } from "~/components/ui/page-styles";
import { cn } from "~/lib/utils";

import { packKeyLabel } from "./catalog";
import { type OrderRow, useSaleOrder } from "./state";

// a row folded: the category on top, the sub-category and pack size side by side under it, "× quantity" on that line; and
// the arrow that opens it (red edge when something in it is missing, after Next)
export function FoldedRow({ row, i }: { row: OrderRow; i: number }) {
  const { t, catalog, openRow, problems, tried } = useSaleOrder();
  const bad = tried && Object.values(problems[i]!).some(Boolean);
  const sub = catalog.subCategoryName(row.categoryId, row.subCategoryId);
  const pack = row.pack ? packKeyLabel(row.pack) : "";
  return (
    <div
      className={cn(
        "grid grid-cols-[minmax(0,1fr)_auto_auto] grid-rows-[auto_auto] items-center gap-x-2 gap-y-0.5 rounded-control py-2 pl-3 pr-1 shadow-[0_0_5px_0]",
        bad ? "shadow-danger/80" : "shadow-chestnut/25",
      )}
    >
      {/* category on the first line; sub-category, pack size and quantity share the second */}
      <span className="col-start-1 row-start-1 truncate text-xs opacity-70">{catalog.categoryName(row.categoryId)}</span>
      <span className="col-start-1 row-start-2 flex min-w-0 flex-wrap gap-x-3 font-semibold">
        <span className="min-w-0 truncate">{sub}</span>
        <span className="tabular shrink-0">{pack}</span>
      </span>
      <span className="tabular col-start-2 row-start-2 self-start font-semibold">
        × {(Number(row.quantity) || 0).toLocaleString("en-IN")}
      </span>
      <button
        type="button"
        onClick={() => openRow(row.key)}
        aria-label={t("rows.open", { name: `${sub} ${pack}` })}
        className={cn(ICON_BUTTON, "col-start-3 row-span-2 row-start-1 size-11")}
      >
        <ChevronDown className="size-5" aria-hidden />
      </button>
    </div>
  );
}
