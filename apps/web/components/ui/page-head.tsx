import type { ReactNode } from "react";

// a page's head on an ivory card (a godown's page, a godown being counted): first the name, a word before it (Godown /
// Office), its tags and a status on the right; then whatever the page puts under it (insights, buttons), if anything.
// No name (the Stock page, its name for screen readers only): just what it holds. Under the name row: the insights
// with the progress bar below their chart on the left, a phone's width; the buttons on the right (under them on a phone)
export function PageHead({
  kind,
  name,
  tags,
  status,
  details,
  insights,
  progress,
  actions,
}: {
  // the word before the name, smaller
  kind?: string;
  name?: string;
  // beside the name (Main, Being counted, Inactive)
  tags?: ReactNode;
  // at the row's right end (a count's Counting / Counted)
  status?: ReactNode;
  // under the name row (a party's full name, phone and town)
  details?: ReactNode;
  // under the name row, on the left: the insights (their chart)
  insights?: ReactNode;
  // below the insights: what it measures on the left, "done of total" on the right, then the bar
  progress?: { label: string; text: string; done: number; total: number };
  // on the right: the page's buttons
  actions?: ReactNode;
}) {
  const left = !!insights || !!progress;
  const share = progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;
  return (
    <div className="on-ivory flex flex-col gap-3 rounded-control bg-ivory p-4 text-chestnut">
      {/* the name row, when there's a name */}
      {name && (
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="flex min-w-0 items-baseline gap-2 font-heading text-2xl font-bold">
          {kind && <span>{kind}</span>}
          <span>{name}</span>
        </h1>
        {tags}
        {status && <span className="ml-auto">{status}</span>}
      </div>
      )}

      {/* under the name, when given */}
      {details}

      {/* the insights with the progress bar under them, then the buttons on the right */}
      {(left || actions) && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          {left && (
            <div className="flex flex-col gap-3 sm:w-[30rem] sm:shrink-0">
              {insights}

              {/* the progress bar, below the chart */}
              {progress && (
                <div className="flex flex-col gap-2">
                  <p className="flex justify-between gap-3 text-sm">
                    <span>{progress.label}</span>
                    <span className="tabular">{progress.text}</span>
                  </p>
                  <div
                    role="progressbar"
                    aria-label={progress.label}
                    aria-valuemin={0}
                    aria-valuemax={progress.total}
                    aria-valuenow={progress.done}
                    className="h-2.5 overflow-hidden rounded-full bg-chestnut/[0.12]"
                  >
                    <i className="block h-full rounded-full bg-chestnut" style={{ width: `${share}%` }} />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* the buttons, on the right */}
          {actions && (
            <div className="flex flex-1 flex-row flex-wrap items-start gap-3 sm:justify-end">{actions}</div>
          )}
        </div>
      )}
    </div>
  );
}
