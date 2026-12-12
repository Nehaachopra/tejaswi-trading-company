"use client";

import { ChartColumn, ChartLine, SlidersHorizontal } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";

import { FilterMenu } from "~/components/ui/filter-menu";
import { FilterSearch } from "~/components/ui/filter-search";
import { FILTER_BAR, FILTER_TRIGGER } from "~/components/ui/page-styles";
import { cn } from "~/lib/utils";

// a list page's bar, under the header while the list scrolls (Stock, Orders, Categories, Products), in two rows: how
// many are listed (a big number with its word, or a few figures side by side), then every filter and the search. Each
// row stays one line and slides sideways when it runs out of room.
// `surface` ivory: the same bar inside a card's scrolled box (a sale's products), chestnut on ivory, at the box's top
// (on a phone, where the page itself scrolls, under the header); an open filter pushes the list down, as every list on a card does
export function ListBar({
  count,
  countLabel,
  filters,
  search,
  stats,
  surface = "chestnut",
}: {
  surface?: "chestnut" | "ivory";
  // in place of the count: a few figures side by side, each a big number with its word (a godown's Items and Quantity)
  // prefix: before the number (₹ on Dues' amounts)
  stats?: { value: number | null; label: string; prefix?: string }[];
  // how many are listed now (after the filters and search); null while loading. Neither this nor stats: no first row
  count?: number | null;
  // the word after it, in the right number ("Product" / "Products")
  countLabel?: string;
  // the second row's filters (FilterPick, FilterToggle)
  filters?: ReactNode;
  search?: { label: string; value: string; onChange: (v: string) => void; maxLength?: number };
}) {
  const ivory = surface === "ivory";
  // the icons before the rows
  const icon = cn("size-4 shrink-0", ivory ? "text-chestnut/70" : "text-ivory/70");
  // the first row's figures: those given, else the count, else none
  const figures: { value: number | null; label: string; prefix?: string }[] = stats ?? (count !== undefined && countLabel ? [{ value: count, label: countLabel }] : []);
  // its height, kept in --list-bar-h (in a card: on its scrolled box), so a list's headings (Products' categories) stick
  // right under it
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = bar.current;
    if (!el) return;
    const root = ivory ? el.parentElement! : document.documentElement;
    const note = new ResizeObserver(() => root.style.setProperty("--list-bar-h", `${el.offsetHeight}px`));
    note.observe(el);
    return () => {
      note.disconnect();
      root.style.removeProperty("--list-bar-h");
    };
  }, [ivory]);
  return (
    <div ref={bar} className={ivory ? "sticky top-16 z-10 -mx-1 bg-ivory px-1 py-2 lg:-top-0.5" : FILTER_BAR}>
      <div className="mx-auto flex w-full flex-col gap-4">
        {/* second row: a filter icon, every filter, then the search (16rem wide); always one row, sliding sideways when it runs out of room */}
        {(filters || search) && (
          <div className={cn("flex flex-nowrap gap-2 overflow-x-auto scrollbar-none", ivory ? "items-start" : "items-center")}>
            <SlidersHorizontal className={cn(icon, ivory && "my-3")} aria-hidden />
            {filters}
            {search && (
              <FilterSearch
                label={search.label}
                value={search.value}
                onChange={search.onChange}
                maxLength={search.maxLength}
                surface={surface}
                className={cn("min-h-9 w-64 min-w-64 shrink-0 flex-none", ivory && "min-h-10")}
              />
            )}
          </div>
        )}
        {/* first row (when there are figures): a chart icon, then each figure, its word then the number large. It slides
            sideways only: the big numbers' glyphs reach past their line, so up and down is clipped, never scrolled */}
        {figures.length > 0 && (
        <div className="flex flex-nowrap items-center gap-4 overflow-x-auto overflow-y-hidden py-1 scrollbar-none" aria-live="polite">
          <ChartLine className={icon} aria-hidden />
          {figures.map((s) => (
            <p
              key={s.label}
              // a thin upright line before every figure after the first
              className={cn("flex shrink-0 items-baseline gap-3 [&+&]:border-l [&+&]:pl-4", ivory ? "[&+&]:border-chestnut/30" : "[&+&]:border-ivory/30")}
            >
              <span className={cn("text-xs font-normal", ivory ? "text-chestnut/70" : "text-ivory/60")}>{s.label}</span>
              
              <span className="tabular font-heading text-xl font-bold leading-none">
                {s.prefix}
                {s.value == null ? "0" : s.value.toLocaleString("en-IN")}
              </span>
              
            </p>
          ))}
        </div>
        )}
      </div>
    </div>
  );
}

// one filter in the bar as a dropdown: "All …" first, then each choice; ivory once set
export function FilterPick<K extends string>(props: {
  label: string;
  allLabel: string;
  value: K | null;
  options: { key: K; label: string; disabled?: boolean; hint?: string }[];
  onPick: (key: K | null) => void;
  disabled?: boolean;
  surface?: "chestnut" | "ivory";
}) {
  return <FilterMenu {...props} />;
}

// one filter in the bar that's on or off (Show inactive): a chip, ivory while on
export function FilterToggle({
  label,
  on,
  onFlip,
}: {
  label: string;
  on: boolean;
  onFlip: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => onFlip(!on)}
      className={cn(
        FILTER_TRIGGER,
        "flex shrink-0 items-center rounded-control border border-ivory/40 font-medium transition-colors hover:border-ivory/70",
        on && "border-ivory bg-ivory text-chestnut",
      )}
    >
      {label}
    </button>
  );
}
