"use client";

import { Search } from "lucide-react";
import { useTranslations } from "next-intl";

import { ClearButton } from "~/components/ui/clear-button";
import { SEARCH_BOX, SEARCH_INPUT } from "~/components/ui/page-styles";
import { cn } from "~/lib/utils";

// a list's search in its filter row, as short as the dropdowns beside it and filling the rest of the row (never under
// 12rem): the magnifier, the box, and ✕ once something
// is typed. Every list page with filters (History, Stock) borrows this one, so they all look the same
export function FilterSearch({
  label,
  value,
  onChange,
  maxLength = 50,
  className,
  surface = "chestnut",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength?: number;
  // a page's own fit (the list bar's: as tall as Filter, narrower on a phone)
  className?: string;
  // on an ivory card: chestnut words and edge
  surface?: "chestnut" | "ivory";
}) {
  const ivory = surface === "ivory";
  const tc = useTranslations("common");
  return (
    <label className={cn(SEARCH_BOX, "relative min-h-9 min-w-48 flex-1", ivory && "border-chestnut/60 focus-within:border-chestnut", className)}>
      <Search className={cn("size-4 shrink-0", ivory ? "text-chestnut/70" : "text-ivory/70")} aria-hidden />
      {/* the name for screen readers; the box is relative so this hidden name stays inside the scrolling row */}
      <span className="sr-only">{label}</span>
      <input
        type="search"
        value={value}
        maxLength={maxLength}
        onChange={(e) => onChange(e.target.value)}
        placeholder={label}
        className={cn(SEARCH_INPUT, "text-sm", ivory && "text-chestnut placeholder:text-chestnut/60")}
      />
      {value && <ClearButton onClear={() => onChange("")} label={tc("clearSearch")} surface={surface} />}
    </label>
  );
}
