import { CalendarDays, Clock, UserRound } from "lucide-react";

// a log row's first line: who made the change (a person mark), and right beside it when (a clock). Every log
// (a document's edits, Moves history) starts its rows with this one, so they all read the same. Given `on` (the
// date), the date gets its own calendar mark and `at` is just the time (Moves history)
export function ByWhen({ by, at, on }: { by: string; at: string; on?: string }) {
  return (
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-chestnut/80">
      <span className="flex min-w-0 items-center gap-1.5 font-semibold">
        <UserRound className="size-3.5 shrink-0" aria-hidden />
        <span className="truncate">{by}</span>
      </span>
      {on && (
        <span className="tabular flex shrink-0 items-center gap-1.5">
          <CalendarDays className="size-3.5 shrink-0" aria-hidden />
          {on}
        </span>
      )}
      <span className="tabular flex shrink-0 items-center gap-1.5">
        <Clock className="size-3.5 shrink-0" aria-hidden />
        {at}
      </span>
    </p>
  );
}
