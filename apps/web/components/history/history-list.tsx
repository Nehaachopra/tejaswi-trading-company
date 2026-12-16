"use client";

import { CircleAlert } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { PAGE } from "~/components/ui/page-styles";
import { Spinner } from "~/components/ui/icons/spinner";
import { byMonth, monthName, monthSpan } from "~/lib/months";
import { cn } from "~/lib/utils";
import { useHistory } from "~/providers/history";

import { AMOUNT_RANGES, type HistoryFilterValues, HistoryFilters } from "./history-filters";
import { HistoryRow } from "./history-row";

// /history: the filters stuck under the header, then each month's heading (stuck under the filters while its rows
// scroll) over one ivory card of its transactions; no wider than 2xl. More load on their own near the end
export function HistoryList() {
  const t = useTranslations("history");
  const locale = useLocale();
  const [filters, setFilters] = useState<HistoryFilterValues>({
    type: null,
    month: null,
    amount: null,
    search: "",
  });
  // the search asked for once typing pauses
  const [search, setSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSearch(filters.search.trim()), 300);
    return () => clearTimeout(timer);
  }, [filters.search]);

  // the filters as the server takes them
  const range = filters.amount ? AMOUNT_RANGES[filters.amount] : null;
  const span = filters.month ? monthSpan(filters.month) : null;
  const list = useHistory({
    // (Payment takes salaries and advances in too)
    types: filters.type === "payment" ? ["payment", "salary"] : filters.type ? [filters.type] : [],
    from: span?.from ?? null,
    to: span?.to ?? null,
    minAmount: range?.min ?? null,
    maxAmount: range?.max ?? null,
    search,
  });
  // the next page once the end of the list comes near
  const end = useRef<HTMLDivElement>(null);
  const { rows, hasMore, loadingMore, loadMore } = list;
  useEffect(() => {
    const el = end.current;
    if (!el || !hasMore) return;
    const seen = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting && !loadingMore) void loadMore();
      },
      { rootMargin: "400px" },
    );
    seen.observe(el);
    return () => seen.disconnect();
  }, [hasMore, loadingMore, loadMore]);

  return (
    <main className={`${PAGE} pb-16`}>
      <h1 className="sr-only">{t("title")}</h1>

      <HistoryFilters value={filters} onChange={setFilters} />

      {list.loading ? (
        <p className="mt-16 flex items-center justify-center gap-2 text-ivory/70">
          <Spinner /> {t("loading")}
        </p>
      ) : list.loadFailed ? (
        <p role="alert" className="mt-16 flex items-center justify-center gap-2">
          <CircleAlert className="size-4" aria-hidden /> {t("loadError")}
        </p>
      ) : rows.length === 0 ? (
        <p className="mt-16 text-center text-ivory/70">{t("empty")}</p>
      ) : (
        // the list, narrower than the page, centred on it
        <div className={cn("flex w-full max-w-2xl flex-col", list.stale && "opacity-60")}>
          {byMonth(rows, (row) => new Date(row.dateTime)).map((g) => (
            <section key={g.month} aria-label={monthName(g.month, locale)}>
              {/* the month, stuck under the filters (the header's 4rem and the filters' 3.25rem) */}
              <h2 className="sticky top-[7.25rem] z-10 bg-chestnut pb-2 pt-3 font-heading text-lg font-bold">
                {monthName(g.month, locale)}
              </h2>
              <ul className="overflow-hidden rounded-control bg-ivory text-chestnut">
                {g.rows.map((row) => (
                  <HistoryRow key={row.id} row={row} />
                ))}
              </ul>
            </section>
          ))}
          {/* where the next page starts loading */}
          <div ref={end} />
          {loadingMore && (
            <p className="mt-4 flex items-center justify-center gap-2 text-ivory/70">
              <Spinner /> {t("loading")}
            </p>
          )}
        </div>
      )}
    </main>
  );
}
