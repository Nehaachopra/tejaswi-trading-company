"use client";

import { SlidersHorizontal } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState, type ReactNode } from "react";

import { FilterSearch } from "~/components/ui/filter-search";
import { FILTER_BAR } from "~/components/ui/page-styles";
import { Sheet } from "~/components/ui/sheet";
import { Switch } from "~/components/ui/switch";
import { cn } from "~/lib/utils";

import { PickMenu } from "../stock/pick-menu";
import { fieldRow } from "../transaction/shared/form-basics";

// a list page's bar, under the header while the list scrolls (Stock, Orders, Categories, Products): how many are listed
// on the left, a big number with its word; Filter and the search on the right. Filter opens every filter in one popup
// (a row each, label left, box right) with Clear and Show N; once any is set the button turns ivory with how many
export function ListBar({
  count,
  countLabel,
  filters,
  setCount = 0,
  onClear,
  showLabel,
  search,
}: {
  // how many are listed now (after the filters and search); null while loading
  count: number | null;
  // the word after it, in the right number ("Product" / "Products")
  countLabel: string;
  // the popup's rows (FilterPickRow, FilterSwitchRow); none: no Filter button
  filters?: ReactNode;
  // how many filters are set
  setCount?: number;
  onClear?: () => void;
  // the popup's closing button ("Show 9 products")
  showLabel?: string;
  search?: { label: string; value: string; onChange: (v: string) => void; maxLength?: number };
}) {
  const t = useTranslations("common");
  const [open, setOpen] = useState(false);

  return (
    <div className={`mt-3 ${FILTER_BAR}`}>
      <div className="mx-auto flex w-full max-w-2xl items-center gap-3">
        {/* the count: the number large, its word beside it */}
        <p className="flex shrink-0 items-baseline gap-1.5" aria-live="polite">
          <span className="tabular font-heading text-3xl font-bold leading-none">
            {count == null ? "–" : count.toLocaleString("en-IN")}
          </span>
          <span className="text-sm font-semibold text-ivory/80">{countLabel}</span>
        </p>

        {/* Filter (ivory with how many once any is set), then the search filling the rest */}
        <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
          {filters && (
            <button
              type="button"
              onClick={() => setOpen(true)}
              aria-haspopup="dialog"
              className={cn(
                "flex min-h-10 shrink-0 items-center gap-1.5 rounded-control border px-3 text-sm font-medium transition-colors",
                setCount > 0
                  ? "border-ivory bg-ivory font-semibold text-chestnut"
                  : "border-ivory/40 hover:border-ivory/70",
              )}
            >
              <SlidersHorizontal className="size-4" aria-hidden />
              {t("filter")}
              {setCount > 0 && (
                <span className="tabular grid min-w-5 place-items-center rounded-[6px] bg-chestnut px-1 text-xs text-ivory">
                  <span className="sr-only">{t("filtersSet", { count: setCount })}</span>
                  <span aria-hidden>{setCount}</span>
                </span>
              )}
            </button>
          )}
          {search && (
            <FilterSearch
              label={search.label}
              value={search.value}
              onChange={search.onChange}
              maxLength={search.maxLength}
              className="min-h-10 min-w-0 sm:max-w-64"
            />
          )}
        </div>
      </div>

      {/* every filter in one popup: the rows, then Clear and Show N */}
      {filters && (
        <Sheet
          popup
          open={open}
          title={t("filter")}
          closeLabel={t("close")}
          onClose={() => setOpen(false)}
        >
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-5">
            {filters}
          </div>
          <footer className="flex shrink-0 flex-col gap-2 border-t border-chestnut/15 px-5 py-4 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClear}
              className="min-h-12 w-full rounded-control border border-chestnut/50 px-5 font-semibold hover:bg-chestnut/[0.06] sm:w-auto"
            >
              {t("clearFilters")}
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="min-h-12 w-full rounded-control bg-chestnut px-6 font-heading text-lg font-bold text-ivory sm:w-auto"
            >
              {showLabel}
            </button>
          </footer>
        </Sheet>
      )}
    </div>
  );
}

// one filter in the popup as a dropdown: "All …" first, then each choice; the list opens under it
export function FilterPickRow<K extends string>({
  label,
  allLabel,
  value,
  options,
  onPick,
  disabled,
}: {
  label: string;
  allLabel: string;
  value: K | null;
  options: { key: K; label: string }[];
  onPick: (key: K | null) => void;
  disabled?: boolean;
}) {
  const picked = options.find((o) => o.key === value);
  return (
    <div className={fieldRow}>
      <span>{label}</span>
      <PickMenu<K | null>
        label={label}
        current={picked ? picked.label : allLabel}
        options={[
          { id: null, name: allLabel },
          ...options.map((o) => ({ id: o.key, name: o.label })),
        ]}
        picked={value}
        onPick={onPick}
        disabled={disabled}
        matchWidth
        inFlow
      />
    </div>
  );
}

// one filter in the popup as a switch (Show inactive)
export function FilterSwitchRow({
  label,
  on,
  onFlip,
}: {
  label: string;
  on: boolean;
  onFlip: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <div className={fieldRow}>
      <span id={id}>{label}</span>
      <span className="flex min-h-11 items-center">
        <Switch on={on} onFlip={onFlip} labelledBy={id} />
      </span>
    </div>
  );
}
