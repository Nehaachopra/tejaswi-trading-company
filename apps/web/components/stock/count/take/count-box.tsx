"use client";

import { Minus, Plus } from "lucide-react";

import { fieldClass } from "~/components/ui/card-form";
import { NumberInput } from "~/components/ui/number-input";
import { cn } from "~/lib/utils";

// the most one pack size can be counted at (stock_count_products.counted_quantity, as the server allows)
export const COUNT_MAX = 1_000_000;

// what was counted of one pack size: − and + beside the box; empty means not counted yet, 0 is counted as none
export function CountBox({
  value,
  onChange,
  label,
  lessLabel,
  moreLabel,
  invalid,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  lessLabel: string;
  moreLabel: string;
  // left empty when Submit was tapped: red
  invalid: boolean;
}) {
  const n = value === "" ? null : Number(value);
  const step = "grid size-11 shrink-0 place-items-center rounded-control border border-chestnut/40 hover:border-chestnut disabled:opacity-40";
  return (
    <span className="flex items-center gap-2">
      {/* one less, never under 0 */}
      <button type="button" aria-label={lessLabel} disabled={!n} onClick={() => onChange(String((n ?? 0) - 1))} className={step}>
        <Minus className="size-4" aria-hidden />
      </button>
      <NumberInput
        value={value}
        maxDigits={7}
        onChange={(v) => onChange(v === "" ? "" : String(Math.min(COUNT_MAX, Number(v))))}
        aria-label={label}
        aria-invalid={invalid || undefined}
        className={cn("tabular min-h-11 w-24 px-2 text-center text-base font-semibold", fieldClass(invalid))}
      />
      {/* one more (from empty: 1), never past the most */}
      <button type="button" aria-label={moreLabel} disabled={(n ?? 0) >= COUNT_MAX} onClick={() => onChange(String((n ?? 0) + 1))} className={step}>
        <Plus className="size-4" aria-hidden />
      </button>
    </span>
  );
}
