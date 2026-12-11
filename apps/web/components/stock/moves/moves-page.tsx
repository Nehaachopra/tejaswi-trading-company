"use client";

import { ArrowLeft, ArrowRight, CircleAlert } from "lucide-react";
import Link from "~/components/ui/app-link";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { ByWhen } from "~/components/ui/by-when";
import { FilterMenu } from "~/components/ui/filter-menu";
import { FILTER_BAR, PAGE } from "~/components/ui/page-styles";
import { Spinner } from "~/components/ui/icons/spinner";
import { titleCase } from "~/lib/format";
import { byMonth, type MonthKey, monthName, monthSpan } from "~/lib/months";
import { useMoveMonths, useStockByGodown, useStockMoves } from "~/providers/stock";
import type { RouterOutputs } from "@repo/trpc/client";

type Move = RouterOutputs["inventory"]["stock"]["moves"][number];

const PAGE_SIZE = 30;

// /stock/moves: the move history, opened from See moves on Stock: ← Stock, then godown and month filters stuck under
// the header, then each month's heading (stuck under the filters) over one ivory card of its moves, as /history;
// newest first, Show older loads more; read-only
export function MovesPage() {
  const t = useTranslations("stock.moves");
  const tn = useTranslations("shell.nav");
  const tg = useTranslations("stock.godowns");
  const format = useFormatter();
  const locale = useLocale();
  const held = useStockByGodown();
  const godowns = (held.stock ?? []).map((g) => ({ key: g.godownId, label: g.godownName }));
  const [godownId, setGodownId] = useState<string | null>(null);
  const [month, setMonth] = useState<MonthKey | null>(null);
  const { months } = useMoveMonths(true);
  const span = month ? monthSpan(month) : null;

  // the first page, then older pages appended below it
  const { first, fetchOlder } = useStockMoves(
    { godownId: godownId ?? undefined, from: span?.from, to: span?.to, limit: PAGE_SIZE },
    true,
  );
  const [older, setOlder] = useState<Move[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  useEffect(() => {
    setOlder([]);
    setHasMore((first.data?.length ?? 0) === PAGE_SIZE);
  }, [first.data]);

  const moves = [...(first.data ?? []), ...older];

  async function showOlder() {
    const last = moves[moves.length - 1];
    if (!last) return;
    setLoadingMore(true);
    try {
      const page = await fetchOlder(last.movedAt);
      setOlder((o) => [...o, ...page]);
      setHasMore(page.length === PAGE_SIZE);
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <main className={`${PAGE} pb-16`}>
      <h1 className="sr-only">{t("title")}</h1>

      {/* back to Stock, in the list's column */}
      <div className="mx-auto w-full max-w-2xl">
        <Link href="/stock" className="flex min-h-11 w-fit items-center gap-1.5 text-sm font-medium">
          <ArrowLeft className="size-4" aria-hidden /> {tn("stock")}
        </Link>
      </div>

      {/* the filters: godown and month, stuck under the header; on a phone they scroll sideways */}
      <div className={FILTER_BAR}>
        <div className="mx-auto flex w-full max-w-2xl flex-nowrap items-center gap-2 overflow-x-auto scrollbar-none">
          <FilterMenu
            label={t("godown")}
            allLabel={t("allGodowns")}
            value={godownId}
            options={godowns}
            onPick={setGodownId}
          />
          <FilterMenu
            label={t("month")}
            allLabel={t("allMonths")}
            value={month}
            options={months.map((k) => ({ key: k, label: monthName(k, locale) }))}
            onPick={setMonth}
          />
        </div>
      </div>

      {/* the moves */}
      {first.isPending ? (
        <p className="mt-16 flex items-center justify-center gap-2 text-ivory/70">
          <Spinner /> {t("loading")}
        </p>
      ) : first.isError ? (
        <p role="alert" className="mt-16 flex items-center justify-center gap-2">
          <CircleAlert className="size-4" aria-hidden /> {t("loadError")}
        </p>
      ) : moves.length === 0 ? (
        <p className="mt-16 text-center text-ivory/70">{t("empty")}</p>
      ) : (
        <div className="mx-auto flex w-full max-w-2xl flex-col">
          {byMonth(moves, (m) => new Date(m.movedAt)).map((g) => (
            <section key={g.month} aria-label={monthName(g.month, locale)}>
              {/* the month, stuck under the filters (the header's 4rem and the filters' 3.25rem) */}
              <h2 className="sticky top-[7.25rem] z-10 bg-chestnut pb-2 pt-3 font-heading text-lg font-bold">
                {monthName(g.month, locale)}
              </h2>
              <ul className="divide-y divide-chestnut/10 overflow-hidden rounded-control bg-ivory text-chestnut">
                {g.rows.map((m) => (
                  <li key={m.id} className="flex flex-col gap-2 px-4 py-3">
                    {/* by whom, then the day (a calendar) and the time (a clock) */}
                    <ByWhen
                      by={m.movedByName}
                      on={format.dateTime(new Date(m.movedAt), { day: "numeric", month: "short", year: "numeric" })}
                      at={format.dateTime(new Date(m.movedAt), { hour: "numeric", minute: "2-digit" })}
                    />
                    {/* the product and how many */}
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="min-w-0 truncate font-bold font-heading">{titleCase(m.productName)}</p>
                      <p className="tabular shrink-0 font-heading text-lg font-bold">
                        × {m.quantity.toLocaleString("en-IN")}
                      </p>
                    </div>
                    {/* from → to, each named as a godown or an office */}
                    <p className="flex items-center gap-1.5 text-sm mt-1">
                      <span className="truncate">{tg(m.fromGodownType)} {m.fromGodownName}</span>
                      <ArrowRight className="size-4 shrink-0 text-chestnut/60" aria-hidden />
                      <span className="truncate">{tg(m.toGodownType)} {m.toGodownName}</span>
                    </p>
                    {/* the vehicle and remarks, each on its own line when there is one */}
                    {m.vehicleNumber && (
                      <p className="text-xs text-chestnut/70">{t("vehicle", { number: m.vehicleNumber })}</p>
                    )}
                    {m.remarks && <p className="text-xs text-chestnut/70">{m.remarks}</p>}
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {/* older moves, a page at a time */}
          {hasMore && (
            <button
              type="button"
              onClick={() => void showOlder()}
              disabled={loadingMore}
              aria-busy={loadingMore}
              className="mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-control border border-ivory/50 text-sm font-medium hover:border-ivory sm:mx-auto sm:w-auto sm:px-6"
            >
              {loadingMore && <Spinner />} {t("more")}
            </button>
          )}
        </div>
      )}
    </main>
  );
}
