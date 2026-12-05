"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";

import { monthName } from "~/lib/months";
import { cn } from "~/lib/utils";
import { useCountMonth } from "~/providers/stock-count";
import { ICON_BUTTON } from "~/components/ui/page-styles";

// "YYYY-MM" a month away
const shift = (month: string, by: number) => {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

// the financial year a day falls in, as its first and last months: April to March ("2026-04" to "2027-03")
const fyMonths = (day: string) => {
  const y = Number(day.slice(0, 4)) - (Number(day.slice(5, 7)) < 4 ? 1 : 0);
  return { first: `${y}-04`, last: `${y + 1}-03` };
};

// the month's days in weeks from Monday: blanks before the 1st, then each day as "YYYY-MM-DD"
const weeksOf = (month: string) => {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const first = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return [...Array<null>(first).fill(null), ...Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`)];
};

// the stock count calendar: one month at a time with arrows to the months before and after, only within the current
// financial year (April to March); a day with a finished
// count is green (matched, or every mismatch resolved) or red (a mismatch still waiting), only its bottom half when
// some godowns weren't counted, and opens that count's page when tapped; any other day is clear. Today has a chestnut
// ring. Days still to come are faded. Under it, what each colour and half means. It sits in a
// card of its own
export function CountCalendar({ month, today, onMonth }: { month: string; today: string; onMonth: (m: string) => void }) {
  const t = useTranslations("stock.count");
  const locale = useLocale();
  const { days } = useCountMonth(month);
  const status = new Map(days.map((d) => [d.date, d]));
  // only the current financial year's months: the arrows stop at April and March
  const fy = fyMonths(today);
  // Monday to Sunday, short, in the reader's language (5 Jan 2026 was a Monday)
  const weekdays = Array.from({ length: 7 }, (_, i) =>
    new Date(Date.UTC(2026, 0, 5 + i)).toLocaleDateString(`${locale}-IN`, { weekday: "short", timeZone: "UTC" }),
  );

  return (
    <section aria-label={t("calendar")}>
      {/* the month with its arrows */}
      <div className="mb-2 flex items-center justify-between">
        <button
          type="button"
          onClick={() => onMonth(shift(month, -1))}
          disabled={month <= fy.first}
          aria-label={t("previous")}
          className={`${ICON_BUTTON} size-10`}
        >
          <ChevronLeft className="size-5" aria-hidden />
        </button>
        <h2 className="font-heading text-xl font-bold">{monthName(month, locale)}</h2>
        <button
          type="button"
          onClick={() => onMonth(shift(month, 1))}
          disabled={month >= fy.last}
          aria-label={t("next")}
          className={`${ICON_BUTTON} size-10`}
        >
          <ChevronRight className="size-5" aria-hidden />
        </button>
      </div>

      {/* the weekdays, then the days */}
      <div className="grid grid-cols-7 gap-1 text-center">
        {weekdays.map((w) => (
          <span key={w} className="py-0.5 text-xs text-chestnut/60">
            {w}
          </span>
        ))}
        {weeksOf(month).map((date, i) => {
          if (!date) return <span key={`blank-${i}`} />;
          const d = status.get(date);
          const day = Number(date.slice(8));
          // today always has a chestnut ring, counted or not
          const ring = date === today && "ring-2 ring-chestnut ring-offset-1 ring-offset-ivory";
          if (!d) {
            return (
              <span key={date} className={cn("tabular grid aspect-square place-items-center rounded-control text-[15px]", date > today && "opacity-35", ring)}>
                {day}
              </span>
            );
          }
          const ok = d.status === "matched";
          return (
            <Link
              key={date}
              href={`/stock/count/${date}`}
              aria-label={`${day}: ${t(d.status)}${d.partial ? `, ${t("partial")}` : ""}`}
              className={cn(
                "tabular grid aspect-square place-items-center rounded-control text-[15px] font-semibold",
                // every godown counted: filled; only some: the bottom half filled under a frame of the colour
                d.partial
                  ? cn("border-2 text-chestnut", ok ? "border-success bg-[linear-gradient(to_top,var(--color-success)_50%,transparent_50%)]" : "border-danger bg-[linear-gradient(to_top,var(--color-danger)_50%,transparent_50%)]")
                  : cn("text-white", ok ? "bg-success" : "bg-danger"),
                ring,
              )}
            >
              {day}
            </Link>
          );
        })}
      </div>

      {/* what the two colours mean */}
      <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5 text-[13px]">
        <span className="flex items-center gap-1.5">
          <i className="size-3.5 rounded bg-success" aria-hidden /> {t("matched")}
        </span>
        <span className="flex items-center gap-1.5">
          <i className="size-3.5 rounded bg-danger" aria-hidden /> {t("mismatched")}
        </span>
        {/* only some godowns counted: the bottom half */}
        <span className="flex items-center gap-1.5">
          <i className="size-3.5 rounded border-2 border-success bg-[linear-gradient(to_top,var(--color-success)_50%,transparent_50%)]" aria-hidden /> {t("partialMatched")}
        </span>
        <span className="flex items-center gap-1.5">
          <i className="size-3.5 rounded border-2 border-danger bg-[linear-gradient(to_top,var(--color-danger)_50%,transparent_50%)]" aria-hidden /> {t("partialMismatched")}
        </span>
      </div>
    </section>
  );
}
