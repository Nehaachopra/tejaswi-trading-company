"use client";

import { Search } from "lucide-react";
import { useTranslations } from "next-intl";

import { ClearButton } from "~/components/ui/clear-button";
import { SEARCH_BOX, SEARCH_INPUT } from "~/components/ui/page-styles";
import { cn } from "~/lib/utils";

// a list's search in its filter row, as short as the dropdowns beside it: the magnifier, the box, and ✕ once something
// is typed. Every list page with filters (History, Stock) borrows this one, so they all look the same
export function FilterSearch({
  label,
  value,
  onChange,
  maxLength = 50,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength?: number;
}) {
  const tc = useTranslations("common");
  return (
    <label className={cn(SEARCH_BOX, "min-h-9 w-48 shrink-0")}>
      <Search className="size-4 shrink-0 text-ivory/70" aria-hidden />
      <span className="sr-only">{label}</span>
      <input
        type="search"
        value={value}
        maxLength={maxLength}
        onChange={(e) => onChange(e.target.value)}
        placeholder={label}
        className={cn(SEARCH_INPUT, "text-sm")}
      />
      {value && <ClearButton onClear={() => onChange("")} label={tc("clearSearch")} />}
    </label>
  );
}
