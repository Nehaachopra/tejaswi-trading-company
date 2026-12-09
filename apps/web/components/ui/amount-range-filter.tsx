"use client";

import { FilterPick } from "~/components/ui/list-bar";
import { NumberInput } from "~/components/ui/number-input";

export type AmountRange = "zero" | "small" | "mid" | "large" | "custom";
export const AMOUNT_RANGES: AmountRange[] = ["zero", "small", "mid", "large", "custom"];

// an amount typed in the bar: see-through with a soft ivory edge, like the search beside it
const AMOUNT_BOX =
  "min-h-9 w-32 shrink-0 rounded-control border border-ivory/40 bg-transparent px-3 text-sm text-ivory outline-none placeholder:text-ivory/60 focus:border-ivory";

// whether an amount (in rupees) falls in a range: zero, up to ₹10,000, ₹10,000 to ₹1,00,000, above ₹1,00,000, or the
// two amounts typed (either may be empty)
export function inAmount(amount: number, range: AmountRange | null, picked: { min: string; max: string }) {
  switch (range) {
    case "zero":
      return amount === 0;
    case "small":
      return amount > 0 && amount <= 10_000;
    case "mid":
      return amount > 10_000 && amount <= 100_000;
    case "large":
      return amount > 100_000;
    case "custom":
      return (picked.min === "" || amount >= Number(picked.min)) && (picked.max === "" || amount <= Number(picked.max));
    default:
      return true;
  }
}

// an amount filter in a list bar (an account's balance), as the date filter: All, Zero, Up to ₹10,000, ₹10,000 to
// ₹1,00,000, Above ₹1,00,000 or Pick range, which shows From ₹ and To ₹ beside it
export function AmountRangeFilter({
  label,
  allLabel,
  rangeLabels,
  minLabel,
  maxLabel,
  range,
  onRange,
  picked,
  onPicked,
}: {
  label: string;
  allLabel: string;
  rangeLabels: Record<AmountRange, string>;
  minLabel: string;
  maxLabel: string;
  range: AmountRange | null;
  onRange: (r: AmountRange | null) => void;
  picked: { min: string; max: string };
  onPicked: (p: { min: string; max: string }) => void;
}) {
  return (
    <>
      <FilterPick
        label={label}
        allLabel={allLabel}
        value={range}
        options={AMOUNT_RANGES.map((r) => ({ key: r, label: rangeLabels[r] }))}
        onPick={onRange}
      />
      {/* a range picked: From ₹ and To ₹ beside the filter, see-through like the search */}
      {range === "custom" && (
        <>
          <NumberInput
            value={picked.min}
            onChange={(min) => onPicked({ ...picked, min })}
            placeholder={minLabel}
            aria-label={`${label}: ${minLabel}`}
            className={AMOUNT_BOX}
          />
          <NumberInput
            value={picked.max}
            onChange={(max) => onPicked({ ...picked, max })}
            placeholder={maxLabel}
            aria-label={`${label}: ${maxLabel}`}
            className={AMOUNT_BOX}
          />
        </>
      )}
    </>
  );
}
