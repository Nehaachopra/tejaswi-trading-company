"use client";

import { useTranslations } from "next-intl";

import { DateInput } from "~/components/ui/date-input";
import { FilterPick } from "~/components/ui/list-bar";

import { indiaDay } from "../account/balance";

export type Range = "today" | "week" | "month" | "lastMonth" | "custom";
export const RANGES: Range[] = ["today", "week", "month", "lastMonth", "custom"];

// a picked day in the bar: see-through with a soft ivory edge, like the search beside it
const DATE_BOX =
  "min-h-9 w-36 shrink-0 rounded-control border border-ivory/40 bg-transparent px-3 text-sm text-ivory outline-none placeholder:text-ivory/60 focus:border-ivory";

// a day as YYYY-MM-DD, moved by whole days
const shift = (day: string, days: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

// the days a range covers, in India: today, this week (Monday to Sunday), this month (all of it), last month, or the
// two days picked (either may be empty)
export function rangeDays(range: Range | null, picked: { from: string; to: string }): { from?: string; to?: string } {
  const today = indiaDay(new Date());
  const monthStart = `${today.slice(0, 8)}01`;
  switch (range) {
    case "today":
      return { from: today, to: today };
    case "week": {
      const monday = shift(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7));
      return { from: monday, to: shift(monday, 6) };
    }
    case "month": {
      const next = shift(monthStart, 32);
      return { from: monthStart, to: shift(`${next.slice(0, 8)}01`, -1) };
    }
    case "lastMonth": {
      const lastEnd = shift(monthStart, -1);
      return { from: `${lastEnd.slice(0, 8)}01`, to: lastEnd };
    }
    case "custom":
      return { from: picked.from || undefined, to: picked.to || undefined };
    default:
      return {};
  }
}

// whether a day (YYYY-MM-DD) falls in a range's days
export const inDays = (day: string, days: { from?: string; to?: string }) =>
  (!days.from || day >= days.from) && (!days.to || day <= days.to);

// a date filter in a list bar (Orders' order date, a party's due and transaction dates): All, Today, This week, This
// month, Last month or Pick dates, which shows From and To beside it
export function DateRangeFilter({
  label,
  allLabel,
  range,
  onRange,
  picked,
  onPicked,
}: {
  label: string;
  allLabel: string;
  range: Range | null;
  onRange: (r: Range | null) => void;
  picked: { from: string; to: string };
  onPicked: (p: { from: string; to: string }) => void;
}) {
  const t = useTranslations("orders.list");
  return (
    <>
      <FilterPick
        label={label}
        allLabel={allLabel}
        value={range}
        options={RANGES.map((r) => ({ key: r, label: t(`ranges.${r}`) }))}
        onPick={onRange}
      />
      {/* two days picked: From and To beside the filter, see-through like the search */}
      {range === "custom" && (
        <>
          <DateInput
            value={picked.from}
            max={picked.to || undefined}
            onChange={(from) => onPicked({ ...picked, from })}
            placeholder={t("from")}
            aria-label={`${label}: ${t("from")}`}
            calendarLabel={t("from")}
            className={DATE_BOX}
          />
          <DateInput
            value={picked.to}
            min={picked.from || undefined}
            onChange={(to) => onPicked({ ...picked, to })}
            placeholder={t("to")}
            aria-label={`${label}: ${t("to")}`}
            calendarLabel={t("to")}
            className={DATE_BOX}
          />
        </>
      )}
    </>
  );
}
