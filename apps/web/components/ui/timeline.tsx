"use client";

import { ChevronDown, UserRound } from "lucide-react";
import { type ReactNode, useState } from "react";

import { Reveal } from "~/components/ui/reveal";
import { titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";

// a day as History shows it: the date, then the day ("13 Nov, Fri"), with the time under it
const dateThenDay = (d: Date, locale: string) =>
  `${d.toLocaleDateString(`${locale}-IN`, { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}, ${d.toLocaleDateString(`${locale}-IN`, { weekday: "short", timeZone: "Asia/Kolkata" })}`;
const timeOf = (d: Date, locale: string) =>
  d.toLocaleTimeString(`${locale}-IN`, {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });

// one event in History: a dot on a line down to the next, what happened (and its details under it), and when
export function TimelineRow({
  at,
  title,
  by,
  facts,
  locale,
  last = false,
  action = null,
  details = null,
}: {
  at: Date;
  // one word: Ordered, Edited, Dispatched, Received, Cancelled
  title: string;
  // who did it (none: not known, a cancel from before it was kept)
  by: string | null;
  // rows under who: label left, value right (Transaction ID, Expected delivery)
  facts: { label: string; value: ReactNode }[];
  locale: string;
  last?: boolean;
  // a button beside the word (Ordered's Original)
  action?: ReactNode;
  // what it changed (an edit's), folded under it until its word is tapped
  details?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <li className="relative grid grid-cols-[0.875rem_minmax(0,1fr)_auto] gap-x-2.5 py-2">
      {!last && (
        <span
          className="absolute bottom-[-0.5rem] left-[0.3125rem] top-6 w-0.5 bg-chestnut/15"
          aria-hidden
        />
      )}
      <span className="mt-1 size-3 rounded-full bg-chestnut" aria-hidden />
      <span className="flex min-w-0 flex-col gap-1">
        {/* the word (an edit's with an arrow that unfolds what it changed), and beside it its button */}
        {details ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="flex min-h-6 items-center gap-1.5 text-left text-sm font-semibold"
          >
            {title}
            <ChevronDown
              className={cn("size-4 shrink-0 transition-transform", open && "rotate-180")}
              aria-hidden
            />
          </button>
        ) : (
          <span className="flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-sm font-semibold">{title}</span>
            {action}
          </span>
        )}
        {/* who did it */}
        {by && (
          <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-chestnut/80">
            <UserRound className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">{titleCase(by)}</span>
          </span>
        )}
        {facts.length > 0 && (
          <dl className="flex flex-col gap-1 text-xs">
            {facts.map((f) => (
              <div key={f.label} className="flex items-baseline justify-between gap-3">
                <dt className="min-w-0 opacity-70">{f.label}</dt>
                <dd className="tabular min-w-0 text-right">{f.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {details && (
          <Reveal show={open} gap="0px">
            {details}
          </Reveal>
        )}
      </span>
      {/* the day and time, on the right */}
      <span className="flex flex-col text-right text-xs opacity-70">
        <span className="whitespace-nowrap">{dateThenDay(at, locale)}</span>
        <span>{timeOf(at, locale)}</span>
      </span>
    </li>
  );
}
