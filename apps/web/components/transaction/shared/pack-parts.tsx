"use client";

import { Minus, Plus } from "lucide-react";
import { useTranslations } from "next-intl";

import { FieldMessage, useNudge } from "~/components/ui/field-message";
import { NumberInput } from "~/components/ui/number-input";
import { cn } from "~/lib/utils";

// how many: − and + at the two ends, the number between, chestnut (empty until typed; never above `max`); `autoFocus`:
// the cursor starts in it when its card opens
export function QuantityBox({
  value,
  onChange,
  max,
  label,
  autoFocus = false,
  min = 1,
  belowNote,
  invalid = false,
  keepZero = false,
  maxDigits = 5,
  note,
}: {
  // a typed 0 stays 0 (a stock count: none found), instead of clearing the box
  keepZero?: boolean;
  maxDigits?: number;
  value: string;
  onChange: (v: string) => void;
  max: number;
  label: string;
  autoFocus?: boolean;
  // required and not typed (after Add was tapped): a red ring
  invalid?: boolean;
  // the fewest it can be (an edit: what the sale had), and the warning when it's pushed under that
  min?: number;
  belowNote?: React.ReactNode;
  // a warning the caller keeps under the box till it takes it away (the quantity reset by a count starting)
  note?: React.ReactNode;
}) {
  const t = useTranslations("transactions.sale");
  const quantity = Number(value) || 0;
  const set = (n: number) => onChange(String(Math.min(max, Math.max(min, n))));
  // the amber warnings, each gone after a while: pushed past what's free (+ at it, or more typed: cut to it), and
  // pushed under the fewest (− at it, or less typed: raised to it)
  const over = useNudge();
  const below = useNudge();
  const warnBelow = () => {
    over.clear();
    if (belowNote) below.nudge();
  };
  const warnOver = () => {
    below.clear();
    over.nudge();
  };
  // with a warning to give, − stays live at the fewest and + at the most, to give it
  const lessOff = belowNote ? quantity < 1 : quantity <= min;
  const moreOff = max <= 0;
  return (
    <span className="flex w-full min-w-0 flex-col gap-1">
      <span className={cn("flex min-h-11 w-full items-center justify-between rounded-control bg-chestnut text-ivory", invalid && "ring-2 ring-danger")}>
        <button
          type="button"
          aria-label={`${t("less")}: ${label}`}
          disabled={lessOff}
          onClick={() => {
            over.clear();
            if (quantity <= min) warnBelow();
            else set(quantity - 1);
          }}
          className="grid h-11 w-8 shrink-0 place-items-center disabled:opacity-40"
        >
          <Minus className="size-4" aria-hidden />
        </button>
        <NumberInput
          autoFocus={autoFocus}
          value={value}
          maxDigits={maxDigits}
          placeholder="0"
          onChange={(v) => {
            const typed = keepZero && /^0+$/.test(v) ? "0" : v.replace(/^0+/, "");
            if (Number(typed) > max) warnOver();
            // (under the fewest is left alone while typing: a larger number passes through smaller ones, 10 → 1 → 12)
            else below.clear();
            onChange(Number(typed) > max ? String(max) : typed);
          }}
          // an edit, on leaving the box: under the fewest is raised to it, with the warning when a smaller number was
          // typed (left empty: back to it, quietly)
          onBlur={() => {
            if (!belowNote || quantity >= min) return;
            if (quantity > 0) warnBelow();
            set(min);
          }}
          aria-label={label}
          className="tabular w-full min-w-0 flex-1 bg-transparent text-center text-base font-bold caret-ivory outline-none placeholder:text-ivory/45"
        />
        <button
          type="button"
          aria-label={`${t("more")}: ${label}`}
          disabled={moreOff}
          onClick={() => (quantity >= max ? warnOver() : (below.clear(), set(quantity + 1)))}
          className="grid h-11 w-9 shrink-0 place-items-center disabled:opacity-40"
        >
          <Plus className="size-4" aria-hidden />
        </button>
      </span>
      {over.shown > 0 && (
        <FieldMessage key={`over${over.shown}`} tone="warning" className="mt-0">
          {t("onlyAvailable", { n: max.toLocaleString("en-IN") })}
        </FieldMessage>
      )}
      {below.shown > 0 && (
        <FieldMessage key={`below${below.shown}`} tone="warning" className="mt-0">
          {belowNote}
        </FieldMessage>
      )}
      {note && (
        <FieldMessage tone="warning" className="mt-0">
          {note}
        </FieldMessage>
      )}
    </span>
  );
}

// how many leave a godown: − and + at the ends, the number between; soft-edged until it has a number, then chestnut
export function GodownStepper({
  value,
  onChange,
  max,
  disabled,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  max: number;
  disabled: boolean;
  label: string;
}) {
  const t = useTranslations("transactions.sale");
  const n = Number(value) || 0;
  const set = (next: number) => onChange(next <= 0 ? "" : String(Math.min(max, next)));
  return (
    <span
      className={cn(
        "flex min-h-10 w-[7.5rem] items-center justify-between rounded-control font-bold",
        n > 0 ? "bg-chestnut text-ivory" : "shadow-[0_0_5px_0] shadow-chestnut/40",
      )}
    >
      <button
        type="button"
        aria-label={`${t("less")}: ${label}`}
        disabled={disabled || n <= 0}
        onClick={() => set(n - 1)}
        className="grid h-10 w-8 shrink-0 place-items-center disabled:opacity-35"
      >
        <Minus className="size-4" aria-hidden />
      </button>
      <NumberInput
        value={value}
        maxDigits={5}
        placeholder="0"
        disabled={disabled}
        onChange={(v) => {
          const typed = Number(v.replace(/^0+/, "")) || 0;
          set(Math.min(typed, max));
        }}
        aria-label={label}
        className={cn(
          "tabular w-full min-w-0 flex-1 bg-transparent text-center text-base outline-none placeholder:opacity-45",
          n > 0 && "caret-ivory",
        )}
      />
      <button
        type="button"
        aria-label={`${t("more")}: ${label}`}
        disabled={disabled || n >= max}
        onClick={() => set(n + 1)}
        className="grid h-10 w-8 shrink-0 place-items-center disabled:opacity-35"
      >
        <Plus className="size-4" aria-hidden />
      </button>
    </span>
  );
}
