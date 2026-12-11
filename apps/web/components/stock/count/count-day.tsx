"use client";

import { ArrowLeft } from "lucide-react";
import Link from "~/components/ui/app-link";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { PAGE } from "~/components/ui/page-styles";
import { Spinner } from "~/components/ui/icons/spinner";
import { cn } from "~/lib/utils";
import { useCountDay } from "~/providers/stock-count";

import { GodownShell } from "../godowns/godown-shell";
import { CountCard, type CountLine } from "./count-product";
import { useCountLogin } from "~/providers/count-login";

import { ResolveSheet } from "./resolve-sheet";

// a day in words: "3 December 2026"
const dayName = (date: string, locale: string) =>
  new Date(`${date}T12:00:00+05:30`).toLocaleDateString(`${locale}-IN`, {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });

// /stock/count/[date]: a finished count's day as a page of its own, in History's centred column: back to the calendar,
// the day in words, then each godown as the Stock page's card (its header stuck under the page header until its last
// product scrolls past; Matched or Not matched where Edit sits there) holding its products as cards (like a sale's
// cart): pack size, name, photo,
// then App quantity, Counted quantity and Difference. A mismatch's card ends with Resolve (the admin, a popup; a sale or
// purchase not recorded is recorded from there), or Resolved after; a matched one has none
export function CountDayPage({ date, isAdmin }: { date: string; isAdmin: boolean }) {
  // Resolve shows for an admin, logged in to the app or to the count on this phone
  const { counter } = useCountLogin();
  const canResolve = isAdmin || counter?.role === "admin";
  const t = useTranslations("stock.count");
  const locale = useLocale();
  const { day, loading, loadFailed } = useCountDay(date);
  const [resolving, setResolving] = useState<CountLine | null>(null);
  return (
    <main className={`${PAGE} flex flex-col gap-3 w-full pb-16`}>
      {/* back to the calendar, then the day */}
      <div className="mx-auto flex w-full flex-col gap-3">
        <Link
          href="/stock/count"
          className="inline-flex min-h-11 w-fit items-center gap-2 text-sm text-ivory/80 hover:text-ivory"
        >
          <ArrowLeft className="size-4" aria-hidden /> {t("title")}
        </Link>
        <h1 className="font-heading text-2xl font-bold">{dayName(date, locale)}</h1>

        {!day ? (
          <p className="flex justify-center py-12 text-ivory/70">
            {loadFailed ? t("loadError") : loading ? <Spinner /> : null}
          </p>
        ) : (
          day.godowns.map((g) => (
            <ComparedGodown
              key={g.godownName}
              godown={g}
              isAdmin={canResolve}
              onResolve={setResolving}
            />
          ))
        )}
      </div>
      <ResolveSheet line={resolving} onClose={() => setResolving(null)} />
    </main>
  );
}

type ComparedGodownData = NonNullable<ReturnType<typeof useCountDay>["day"]>["godowns"][number];

// a counted godown as the Stock page shows it, Matched or Not matched where Edit sits there, its products as cards
// with App, Counted and Difference, and Resolve on each mismatch (the day page, and a godown just submitted)
export function ComparedGodown({
  godown: g,
  isAdmin,
  onResolve,
  collapsible = true,
}: {
  godown: ComparedGodownData;
  isAdmin: boolean;
  onResolve: (line: CountLine) => void;
  // off on the godown's own counting page: always open, no arrow
  collapsible?: boolean;
}) {
  const t = useTranslations("stock.count");
  return (
    <GodownShell
      id={g.godownId ?? g.godownName}
      name={g.godownName}
      stickTop="top-16"
      grid="fixed"
      collapsible={collapsible}
      items={g.lines.length}
      // the app's quantity, as the Stock page's card shows
      quantity={g.lines.reduce((sum, l) => sum + l.systemQuantity, 0)}
      corner={
        <span
          className={cn(
            "inline-flex min-h-9 items-center rounded-control border border-current px-3 text-sm font-semibold",
            g.matched ? "text-success" : "text-danger",
          )}
        >
          {g.matched ? t("godownMatched") : t("godownNotMatched")}
        </span>
      }
    >
      {g.lines.map((l) => (
        <CountCard
          key={l.id}
          line={l}
          action={<LineAction line={l} isAdmin={isAdmin} onResolve={() => onResolve(l)} />}
        />
      ))}
    </GodownShell>
  );
}

// one line's action: nothing once nothing is left (matched or resolved); otherwise Resolve (the admin), or Waiting
function LineAction({
  line,
  isAdmin,
  onResolve,
}: {
  line: CountLine;
  isAdmin: boolean;
  onResolve: () => void;
}) {
  const t = useTranslations("stock.count");
  if (line.countedQuantity === line.systemQuantity || line.resolved) return null;
  return isAdmin ? (
    <button
      type="button"
      onClick={onResolve}
      className="flex min-h-10 w-full items-center justify-center rounded-control border border-chestnut text-sm font-semibold hover:bg-chestnut/[0.06]"
    >
      {t("resolve")}
    </button>
  ) : (
    <span className="flex min-h-10 items-center justify-center text-sm font-normal text-chestnut/70">
      {t("waiting")}
    </span>
  );
}
