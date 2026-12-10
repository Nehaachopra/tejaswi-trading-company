"use client";

import type { ReactNode } from "react";

import { rupees } from "~/lib/format";
import { cn } from "~/lib/utils";

// one row of a breakup: its name, then the unit's figure and the pack's, each a ₹ box or a worked-out number (null:
// not known yet); `lineAbove` draws a line over it (the with-GST total)
export type BreakupRow = { key: string; label: ReactNode; unit: ReactNode | number | null; pack: ReactNode | number | null; lineAbove?: boolean };

const figure = "tabular flex min-h-11 min-w-0 items-center justify-end whitespace-nowrap font-bold";

// a figure, or a dash until it's known; a box as it is
const cell = (v: ReactNode | number | null) => (typeof v === "number" ? <span className={figure}>{rupees(v)}</span> : v == null ? <span className={figure}>–</span> : v);

// Add product's price and cost breakups, the same table: name | Per unit | Per pack, the headings small and muted with
// a line under them (as the order line's table), one row each for the figure before GST, its GST and with GST
export function BreakupTable({ unitHeading, packHeading, rows }: { unitHeading: string; packHeading: string; rows: BreakupRow[] }) {
  return (
    // (the two figure columns share what the name leaves, the unit's narrower than the pack's, so it fits a phone: names
    // wrap, never the figures)
    <div className="grid grid-cols-[minmax(3.5rem,auto)_minmax(0,4fr)_minmax(0,5fr)] items-start gap-x-2 gap-y-3 text-sm sm:gap-x-3">
      <span />
      <span className="text-right text-xs font-semibold opacity-60">{unitHeading}</span>
      <span className="text-right text-xs font-semibold opacity-60">{packHeading}</span>
      <div className="col-span-full -my-1 border-t border-chestnut/15" />
      {rows.map((r) => (
        <div key={r.key} className="contents">
          {r.lineAbove && <div className="col-span-full -my-1 border-t border-chestnut/15" />}
          <span className={cn("flex min-h-11 min-w-0 max-w-[6.5rem] items-center break-words leading-tight")}>{r.label}</span>
          {cell(r.unit)}
          {cell(r.pack)}
        </div>
      ))}
    </div>
  );
}
