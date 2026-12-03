"use client";

import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useLocale } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { cn } from "~/lib/utils";

// a day ("2026-11-14") moved by some days or months, and today's in India; all as "yyyy-mm-dd"
const asDate = (day: string) => new Date(`${day}T00:00:00Z`);
const dayOf = (d: Date) => d.toISOString().slice(0, 10);
const plusDays = (day: string, n: number) => dayOf(new Date(asDate(day).getTime() + n * 86_400_000));
const monthOf = (day: string) => day.slice(0, 7);
const plusMonths = (month: string, n: number) => {
  const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + n, 1));
  return dayOf(d).slice(0, 7);
};
const todayInIndia = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

// A month to pick a day from, in the app's look: the month and year between ‹ and ›, the weekday letters (Sunday first),
// then the days. The day picked is filled chestnut, today is bold, and days outside `min`–`max` are faded and can't be
// picked; the arrows stop at the months those allow. Arrow keys move a day or a week, Page Up and Page Down a month,
// Enter picks. Tapping the month's name shows the years, a year then its months, a month then its days, so a day years
// away needs no long run of arrows. Any form can use it on its own; DateInput opens it under its field
export function Calendar({
  value,
  onPick,
  min,
  max,
  label,
  className,
}: {
  value: string;
  onPick: (day: string) => void;
  min?: string;
  max?: string;
  // what it's for, read out
  label: string;
  className?: string;
}) {
  const locale = useLocale();
  const today = todayInIndia();
  // the day the keyboard is on: the one picked, else today, kept within what can be picked
  const start = value || (max && today > max ? max : min && today < min ? min : today);
  const [focus, setFocus] = useState(start);
  const [month, setMonth] = useState(monthOf(start));
  // what's showing: the days of a month, the years (twelve at a time, from `yearsFrom`), or a year's months
  const [view, setView] = useState<"days" | "years" | "months">("days");
  const [yearsFrom, setYearsFrom] = useState(Number(start.slice(0, 4)) - 10);
  const [year, setYear] = useState(Number(start.slice(0, 4)));
  const grid = useRef<HTMLDivElement>(null);
  // the keyboard moved to a day: the cursor goes with it once it's shown
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    grid.current?.querySelector<HTMLButtonElement>(`[data-day="${focus}"]`)?.focus();
  }, [focus, month]);

  const allowed = (day: string) => (!min || day >= min) && (!max || day <= max);
  // a year or a month can be picked when some day in it can
  const yearAllowed = (y: number) => (!min || y >= Number(min.slice(0, 4))) && (!max || y <= Number(max.slice(0, 4)));
  const monthAllowed = (m: string) => (!min || m >= monthOf(min)) && (!max || m <= monthOf(max));
  const monthName = (m: string) => new Intl.DateTimeFormat(`${locale}-IN`, { month: "short", timeZone: "UTC" }).format(asDate(`${m}-01`));
  const canBack = !min || plusMonths(month, -1) >= monthOf(min);
  const canOn = !max || plusMonths(month, 1) <= monthOf(max);

  // the month's name and year, and the weekday letters, in the app's language
  const title = new Intl.DateTimeFormat(`${locale}-IN`, { month: "long", year: "numeric", timeZone: "UTC" }).format(asDate(`${month}-01`));
  // (4 January 2026 was a Sunday)
  const weekdays = Array.from({ length: 7 }, (_, i) =>
    new Intl.DateTimeFormat(`${locale}-IN`, { weekday: "narrow", timeZone: "UTC" }).format(asDate(plusDays("2026-01-04", i))),
  );
  const first = `${month}-01`;
  const blanks = asDate(first).getUTCDay();
  const length = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  const days = Array.from({ length }, (_, i) => plusDays(first, i));

  // the keyboard: a day, a week or a month at a time, never past what can be picked
  function onKey(e: React.KeyboardEvent) {
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    let next: string | null = null;
    if (e.key in step) next = plusDays(focus, step[e.key]!);
    else if (e.key === "PageUp" || e.key === "PageDown") {
      const to = plusMonths(monthOf(focus), e.key === "PageUp" ? -1 : 1);
      const last = new Date(Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)), 0)).getUTCDate();
      next = `${to}-${String(Math.min(Number(focus.slice(8)), last)).padStart(2, "0")}`;
    } else if (e.key === "Home") next = first;
    else if (e.key === "End") next = days[days.length - 1]!;
    if (!next) return;
    e.preventDefault();
    if (!allowed(next)) return;
    moved.current = true;
    setFocus(next);
    setMonth(monthOf(next));
  }

  return (
    <div
      role="group"
      aria-label={label}
      className={cn("on-ivory flex w-full max-w-80 flex-col gap-2 rounded-control bg-ivory p-3 text-chestnut shadow-[0_0_5px_0] shadow-chestnut/40", className)}
    >
      {/* the month (or the years, or a year), with the ones before and after either side; the title opens the years */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          aria-label={
            view === "days"
              ? new Intl.DateTimeFormat(`${locale}-IN`, { month: "long", year: "numeric", timeZone: "UTC" }).format(asDate(`${plusMonths(month, -1)}-01`))
              : view === "months"
                ? String(year - 1)
                : `${yearsFrom - 12} – ${yearsFrom - 1}`
          }
          disabled={view === "days" ? !canBack : view === "months" ? !yearAllowed(year - 1) : !yearAllowed(yearsFrom - 1)}
          onClick={() => (view === "days" ? setMonth(plusMonths(month, -1)) : view === "months" ? setYear(year - 1) : setYearsFrom(yearsFrom - 12))}
          className="grid size-11 place-items-center rounded-control transition-colors hover:bg-chestnut/[0.06] disabled:opacity-30 disabled:hover:bg-transparent"
        >
          <ChevronLeft className="size-5" aria-hidden />
        </button>
        {view === "years" ? (
          <p aria-live="polite" className="tabular text-sm font-semibold">
            {`${yearsFrom} – ${yearsFrom + 11}`}
          </p>
        ) : (
          <button
            type="button"
            aria-live="polite"
            onClick={() => {
              const y = view === "days" ? Number(month.slice(0, 4)) : year;
              setYearsFrom(y - 10);
              setView("years");
            }}
            className="flex min-h-11 items-center gap-1 rounded-control px-2 text-sm font-semibold transition-colors hover:bg-chestnut/[0.06]"
          >
            {view === "days" ? title : year}
            <ChevronDown className="size-4" aria-hidden />
          </button>
        )}
        <button
          type="button"
          aria-label={
            view === "days"
              ? new Intl.DateTimeFormat(`${locale}-IN`, { month: "long", year: "numeric", timeZone: "UTC" }).format(asDate(`${plusMonths(month, 1)}-01`))
              : view === "months"
                ? String(year + 1)
                : `${yearsFrom + 12} – ${yearsFrom + 23}`
          }
          disabled={view === "days" ? !canOn : view === "months" ? !yearAllowed(year + 1) : !yearAllowed(yearsFrom + 12)}
          onClick={() => (view === "days" ? setMonth(plusMonths(month, 1)) : view === "months" ? setYear(year + 1) : setYearsFrom(yearsFrom + 12))}
          className="grid size-11 place-items-center rounded-control transition-colors hover:bg-chestnut/[0.06] disabled:opacity-30 disabled:hover:bg-transparent"
        >
          <ChevronRight className="size-5" aria-hidden />
        </button>
      </div>

      {/* the years, twelve at a time: one picked shows its months */}
      {view === "years" && (
        <div className="tabular grid grid-cols-3 gap-1 text-sm">
          {Array.from({ length: 12 }, (_, i) => yearsFrom + i).map((y) => (
            <button
              key={y}
              type="button"
              disabled={!yearAllowed(y)}
              aria-pressed={y === Number(month.slice(0, 4))}
              onClick={() => {
                setYear(y);
                setView("months");
              }}
              className={cn(
                "grid min-h-11 place-items-center rounded-control transition-colors",
                y === Number(month.slice(0, 4)) ? "bg-chestnut font-bold text-ivory" : "hover:bg-chestnut/[0.06]",
                !yearAllowed(y) && "opacity-30 hover:bg-transparent",
              )}
            >
              {y}
            </button>
          ))}
        </div>
      )}

      {/* a year's months: one picked shows its days */}
      {view === "months" && (
        <div className="grid grid-cols-4 gap-1 text-sm">
          {Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`).map((m) => (
            <button
              key={m}
              type="button"
              disabled={!monthAllowed(m)}
              aria-pressed={m === month}
              onClick={() => {
                setMonth(m);
                setView("days");
              }}
              className={cn(
                "grid min-h-11 place-items-center rounded-control transition-colors",
                m === month ? "bg-chestnut font-bold text-ivory" : "hover:bg-chestnut/[0.06]",
                !monthAllowed(m) && "opacity-30 hover:bg-transparent",
              )}
            >
              {monthName(m)}
            </button>
          ))}
        </div>
      )}

      {/* the weekday letters, then the days under them */}
      <div ref={grid} onKeyDown={onKey} className={cn("tabular grid grid-cols-7 gap-1 text-center text-xs", view !== "days" && "hidden")}>
        {weekdays.map((w, i) => (
          <span key={i} aria-hidden className="py-1 font-semibold text-chestnut/70">
            {w}
          </span>
        ))}
        {Array.from({ length: blanks }, (_, i) => (
          <span key={`b${i}`} aria-hidden />
        ))}
        {days.map((day) => {
          const on = day === value;
          const can = allowed(day);
          // one day takes the Tab key (the keyboard's day, or the month's first that can be picked); the arrows move on
          const tabDay = monthOf(focus) === month ? focus : days.find(allowed);
          return (
            <button
              key={day}
              type="button"
              data-day={day}
              tabIndex={day === tabDay ? 0 : -1}
              disabled={!can}
              aria-pressed={on}
              aria-label={new Intl.DateTimeFormat(`${locale}-IN`, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(asDate(day))}
              aria-current={day === today ? "date" : undefined}
              onClick={() => onPick(day)}
              className={cn(
                "grid min-h-10 place-items-center rounded-control text-sm transition-colors",
                on ? "bg-chestnut font-bold text-ivory" : "hover:bg-chestnut/[0.06]",
                day === today && !on && "font-bold underline underline-offset-4",
                !can && "opacity-30 hover:bg-transparent",
              )}
            >
              {Number(day.slice(8))}
            </button>
          );
        })}
      </div>
    </div>
  );
}
