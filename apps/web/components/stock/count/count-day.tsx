"use client";

import { ArrowLeft, ChevronDown } from "lucide-react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { PAGE } from "~/components/ui/page-styles";
import { Spinner } from "~/components/ui/icons/spinner";
import { cn } from "~/lib/utils";
import { useCountDay } from "~/providers/stock-count";

import { GodownShell } from "../godowns/godown-shell";
import { CountCard, type CountLine } from "./count-product";
import { ResolveSheet } from "./resolve-sheet";

// a day in words: "3 December 2026"
const dayName = (date: string, locale: string) =>
  new Date(`${date}T12:00:00+05:30`).toLocaleDateString(`${locale}-IN`, { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });

// /stock/count/[date]: a finished count's day as a page of its own, in History's centred column: back to the calendar,
// the day in words, then each godown as the Stock page's card (its header stuck under the page header until its last
// product scrolls past; Matched or Not matched where Edit sits there) holding its products as cards (like a sale's
// cart): pack size, name, photo,
// then App quantity, Counted quantity and Difference. A mismatch's card ends with Resolve (the admin, a popup; a sale or
// purchase not recorded is recorded from there), or Resolved after; a matched one has none
export function CountDayPage({ date, isAdmin }: { date: string; isAdmin: boolean }) {
  const t = useTranslations("stock.count");
  const locale = useLocale();
  const { day, loading, loadFailed } = useCountDay(date);
  const [resolving, setResolving] = useState<CountLine | null>(null);
  return (
    <main className={`${PAGE} pb-16`}>
      {/* back to the calendar, then the day */}
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-3">
        <Link href="/stock/count" className="inline-flex min-h-11 w-fit items-center gap-2 text-sm text-ivory/80 hover:text-ivory">
          <ArrowLeft className="size-4" aria-hidden /> {t("title")}
        </Link>
        <h1 className="font-heading text-2xl font-bold">{dayName(date, locale)}</h1>

        {!day ? (
          <p className="flex justify-center py-12 text-ivory/70">{loadFailed ? t("loadError") : loading ? <Spinner /> : null}</p>
        ) : (
          day.godowns.map((g) => (
            // the godown as the Stock page shows it, Matched or Not matched where Edit sits there
            <GodownShell
              key={g.godownName}
              id={g.godownId ?? g.godownName}
              name={g.godownName}
              stickTop="top-16"
              grid="fixed"
              items={g.lines.length}
              quantity={g.lines.reduce((sum, l) => sum + l.countedQuantity, 0)}
              corner={
                <span className={cn("inline-flex min-h-9 items-center rounded-control border border-current px-3 text-sm font-semibold", g.matched ? "text-success" : "text-danger")}>
                  {g.matched ? t("godownMatched") : t("godownNotMatched")}
                </span>
              }
            >
              {g.lines.map((l) => (
                <CountCard key={l.id} line={l} action={<LineAction line={l} isAdmin={isAdmin} onResolve={() => setResolving(l)} />} />
              ))}
            </GodownShell>
          ))
        )}
      </div>
      <ResolveSheet line={resolving} onClose={() => setResolving(null)} />
    </main>
  );
}

// one line's action: nothing when it matched. Once some of it is cleared, a Resolved row (green when all is) that opens
// how: each way and how many, a sale's or purchase's ID leading to it in History, the remark under it. While some is
// left, Resolve (the admin) under it, or Waiting
function LineAction({ line, isAdmin, onResolve }: { line: CountLine; isAdmin: boolean; onResolve: () => void }) {
  const t = useTranslations("stock.count");
  const [open, setOpen] = useState(false);
  if (line.countedQuantity === line.systemQuantity) return null;
  const button = "flex min-h-10 w-full items-center justify-center rounded-control border border-chestnut text-sm font-semibold hover:bg-chestnut/[0.06]";
  const note = "flex min-h-10 items-center justify-center text-sm font-normal text-chestnut/70";
  const cleared = line.resolutions.reduce((a, r) => a + r.quantity, 0);
  return (
    <div className="flex flex-col gap-2">
      {line.resolutions.length > 0 && (
        <div className="rounded-control border border-chestnut/15">
          {/* Resolved, how many of the difference, and the arrow */}
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            className={cn("flex min-h-10 w-full items-center gap-1.5 px-2.5 text-left text-sm font-semibold", line.resolved && "text-success")}
          >
            <span className="flex-1">{t("resolved")}</span>
            <span className="tabular">{cleared.toLocaleString("en-IN")}</span>
            <ChevronDown className={cn("size-4 shrink-0 transition-transform", open && "rotate-180")} aria-hidden />
          </button>

          {/* how: each way, and how many */}
          {open && (
            <ul className="flex flex-col gap-1.5 border-t border-chestnut/15 px-2.5 py-2 text-xs">
              {line.resolutions.map((r, i) => {
                const record = r.type === "sale" || r.type === "purchase";
                return (
                  <li key={i} className="flex flex-col">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="min-w-0">
                        {record ? t(r.type === "sale" ? "viaSale" : "viaPurchase") : t(`reasons.${r.how}`)}{" "}
                        {record ? (
                          <Link href={`/history/${r.transactionId}`} className="font-semibold underline underline-offset-2">
                            {r.assignedId}
                          </Link>
                        ) : null}
                      </span>
                      <b className="tabular shrink-0 text-sm">{r.quantity.toLocaleString("en-IN")}</b>
                    </span>
                    {r.remarks && <span className="break-words opacity-70">{r.remarks}</span>}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* what's left: Resolve (the admin), or Waiting */}
      {!line.resolved &&
        (isAdmin ? (
          <button type="button" onClick={onResolve} className={button}>
            {t("resolve")}
          </button>
        ) : (
          <span className={note}>{t("waiting")}</span>
        ))}
    </div>
  );
}
