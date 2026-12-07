"use client";

import { ArrowRight, CircleAlert } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { ByWhen } from "~/components/ui/by-when";
import { FilterMenu } from "~/components/ui/filter-menu";
import { Sheet } from "~/components/ui/sheet";
import { Spinner } from "~/components/ui/icons/spinner";
import { titleCase } from "~/lib/format";
import { byMonth, type MonthKey, monthName, monthSpan } from "~/lib/months";
import { useMoveMonths, useStockMoves } from "~/providers/stock";
import type { RouterOutputs } from "@repo/trpc/client";

type Move = RouterOutputs["inventory"]["stock"]["moves"][number];

const PAGE = 30;

// the move history, newest first, with godown and month filters, each month's name stuck at the top while its moves
// scroll (as /history); Show older loads more; read-only
export function MovesSheet({
  open,
  godowns,
  onClose,
}: {
  open: boolean;
  godowns: { id: string; name: string }[];
  onClose: () => void;
}) {
  const t = useTranslations("stock.moves");
  const format = useFormatter();
  const locale = useLocale();
  const [godownId, setGodownId] = useState<string | null>(null);
  const [month, setMonth] = useState<MonthKey | null>(null);
  const { months } = useMoveMonths(open);
  const span = month ? monthSpan(month) : null;

  // the first page, then older pages appended below it
  const { first, fetchOlder } = useStockMoves(
    { godownId: godownId ?? undefined, from: span?.from, to: span?.to, limit: PAGE },
    open,
  );
  const [older, setOlder] = useState<Move[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  useEffect(() => {
    setOlder([]);
    setHasMore((first.data?.length ?? 0) === PAGE);
  }, [first.data]);

  const moves = [...(first.data ?? []), ...older];

  async function showOlder() {
    const last = moves[moves.length - 1];
    if (!last) return;
    setLoadingMore(true);
    try {
      const page = await fetchOlder(last.movedAt);
      setOlder((o) => [...o, ...page]);
      setHasMore(page.length === PAGE);
    } finally {
      setLoadingMore(false);
    }
  }

  const close = () => {
    setGodownId(null);
    setMonth(null);
    onClose();
  };

  return (
    <Sheet popup open={open} title={t("title")} closeLabel={t("close")} onClose={close} dismissible>
      {/* the filters: godown and month, chips as the Stock page's (on ivory: chestnut once set, their lists opening in place) */}
      <div className="flex shrink-0 flex-wrap items-start gap-2 border-b border-chestnut/15 px-5 py-3">
        <FilterMenu
          surface="ivory"
          label={t("godown")}
          allLabel={t("allGodowns")}
          value={godownId}
          options={godowns.map((g) => ({ key: g.id, label: g.name }))}
          onPick={setGodownId}
        />
        <FilterMenu
          surface="ivory"
          label={t("month")}
          allLabel={t("allMonths")}
          value={month}
          options={months.map((k) => ({ key: k, label: monthName(k, locale) }))}
          onPick={setMonth}
        />
      </div>

      {/* the moves */}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pb-3">
        {first.isPending ? (
          <p className="flex justify-center py-16 text-chestnut/70">
            <Spinner />
          </p>
        ) : first.isError ? (
          <p role="alert" className="flex items-center justify-center gap-2 py-16">
            <CircleAlert className="size-4" aria-hidden /> {t("loadError")}
          </p>
        ) : moves.length === 0 ? (
          <p className="py-16 text-center text-chestnut/70">{t("empty")}</p>
        ) : (
          <>
            {byMonth(moves, (m) => new Date(m.movedAt)).map((g) => (
              <section key={g.month} aria-label={monthName(g.month, locale)}>
                {/* the month, stuck at the top of the list while its moves scroll */}
                <h3 className="sticky top-0 z-10 bg-ivory pb-1 pt-3 font-heading text-lg font-bold">
                  {monthName(g.month, locale)}
                </h3>
                <ul className="divide-y divide-chestnut/10">
                  {g.rows.map((m) => (
                    <li key={m.id} className="flex flex-col gap-1 py-3">
                      {/* by whom, then when */}
                      <ByWhen
                        by={m.movedByName}
                        at={format.dateTime(new Date(m.movedAt), {
                          day: "numeric",
                          month: "short",
                          hour: "numeric",
                          minute: "2-digit",
                        })}
                      />
                      {/* the product and how many */}
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="min-w-0 truncate font-medium">{titleCase(m.productName)}</p>
                        <p className="tabular shrink-0 font-heading text-lg font-bold">
                          × {m.quantity.toLocaleString("en-IN")}
                        </p>
                      </div>
                      {/* from → to */}
                      <p className="flex items-center gap-1.5 text-sm">
                        <span className="truncate">{m.fromGodownName}</span>
                        <ArrowRight className="size-4 shrink-0 text-chestnut/60" aria-hidden />
                        <span className="truncate">{m.toGodownName}</span>
                      </p>
                      {/* the vehicle and remarks, each on its own line when there is one */}
                      {m.vehicleNumber && (
                        <p className="text-xs text-chestnut/70">
                          {t("vehicle", { number: m.vehicleNumber })}
                        </p>
                      )}
                      {m.remarks && <p className="text-xs text-chestnut/70">{m.remarks}</p>}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {hasMore && (
              <button
                type="button"
                onClick={() => void showOlder()}
                disabled={loadingMore}
                aria-busy={loadingMore}
                className="my-3 flex min-h-11 items-center justify-center gap-2 rounded-control border border-chestnut/50 text-sm font-medium hover:border-chestnut"
              >
                {loadingMore && <Spinner />} {t("more")}
              </button>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}
