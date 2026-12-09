"use client";

import {
  ArrowDownLeft,
  ArrowUpRight,
  CircleAlert,
  HandCoins,
  Landmark,
  type LucideIcon,
  Plus,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { FilterPick, ListBar } from "~/components/ui/list-bar";
import { PageHead } from "~/components/ui/page-head";
import { MAIN_ON_IVORY, PAGE } from "~/components/ui/page-styles";
import { Spinner } from "~/components/ui/icons/spinner";
import { useLocalLetters } from "~/lib/use-local-letters";
import { cn } from "~/lib/utils";
import { useDues } from "~/providers/dues";
import type { RouterOutputs } from "@repo/trpc/client";

import type { DueKind } from "./due-kinds";
import { DueInsights, DUE_STATUSES, type DueStatus } from "./due-insights";
import { NEAR_DAYS, daysUntil } from "./due-parts";
import { DueTile } from "./due-tile";
import { OldDuePopup } from "./old-due-popup";

// each type's sign: money coming in from debtors, going out to creditors, a loan we gave, a loan from a lender
export const TAB_ICON: Record<DueKind, LucideIcon> = {
  debtor: ArrowDownLeft,
  creditor: ArrowUpRight,
  loanGiven: HandCoins,
  loanTaken: Landmark,
};

type Board = RouterOutputs["transactions"]["due"]["list"];
export type Party = Board["list"][number];

// a party's standing: overdue if anything is, else almost due when the next due is within NEAR_DAYS, else not due
export const statusOf = (p: Party): DueStatus =>
  p.overdue > 0 ? "overdue" : p.nextDueOn && daysUntil(p.nextDueOn) <= NEAR_DAYS ? "almost" : "notDue";

// /dues/[kind], admin only: one kind's dues (Debtors, Creditors, Lenders, Borrowers, each its own page from the
// sidebar). The head (as Stock's): a pie of how many parties are overdue, almost due
// and not due, + Old due on the right; then the list bar under the header (parties, due and overdue; due, town and a
// search); then a tile per party (as Orders' tiles), most overdue first; tapping one opens that party's dues page
export function DuesBoard({ kind }: { kind: DueKind }) {
  const t = useTranslations("dues");
  const tf = useTranslations("dues.filters");
  const ti = useTranslations("dues.insights");
  // names and towns in the app's letters
  const local = useLocalLetters();
  const [status, setStatus] = useState<DueStatus | null>(null);
  const [town, setTown] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const dues = useDues(kind);
  // + Old due's popup is open
  const [adding, setAdding] = useState(false);

  const board = dues.board;
  const list = board?.list ?? [];
  const towns = [...new Set(list.map((p) => p.city).filter((c): c is string => !!c))].sort((a, b) =>
    a.localeCompare(b),
  );

  // the town and the search narrow the pie and the figures too; the due filter only narrows the cards
  const query = search.trim().toLowerCase();
  const narrowed = list
    .filter((p) => town === null || p.city === town)
    .filter(
      (p) =>
        query === "" ||
        [p.partyName, local(p.partyName), p.shortName, p.partyPhone, p.city]
          .some((v) => v?.toLowerCase().includes(query)),
    );
  const counts = Object.fromEntries(
    DUE_STATUSES.map((s) => [s, narrowed.filter((p) => statusOf(p) === s).length]),
  ) as Record<DueStatus, number>;
  const shown = narrowed
    .filter((p) => status === null || statusOf(p) === status)
    .sort((a, b) => b.overdue - a.overdue || b.left - a.left);
  const total = narrowed.reduce((sum, p) => sum + Math.round(p.left * 100), 0) / 100;
  const overdue = narrowed.reduce((sum, p) => sum + Math.round(p.overdue * 100), 0) / 100;

  return (
    <main className={`${PAGE} pb-16 flex flex-col gap-3`}>
      <h1 className="sr-only">{t("title")}</h1>
      <OldDuePopup kind={kind} open={adding} onClose={() => setAdding(false)} />

      {/* the head on an ivory card, as Stock's: the pie on the left, + Old due on the right (under it on a phone) */}
      <PageHead
        insights={!dues.loadFailed && <DueInsights counts={counts} loading={dues.loading} />}
        actions={
          <button type="button" onClick={() => setAdding(true)} className={MAIN_ON_IVORY}>
            <Plus className="size-5" aria-hidden /> {t("oldDue")}
          </button>
        }
      />

      {/* the filters (type, due, town) and the search, then how many parties with what's due and overdue */}
      <ListBar
        stats={[
          { value: dues.loading ? null : shown.length, label: ti("partiesLabel") },
          { value: dues.loading ? null : Math.round(total), label: ti("dueRupees"), prefix: "₹" },
          { value: dues.loading ? null : Math.round(overdue), label: ti("overdueRupees"), prefix: "₹" },
        ]}
        filters={
          <>
            <FilterPick
              label={tf("due")}
              allLabel={tf("allDue")}
              value={status}
              options={DUE_STATUSES.map((s) => ({ key: s, label: tf(s) }))}
              onPick={setStatus}
            />
            <FilterPick
              label={tf("town")}
              allLabel={tf("allTowns")}
              value={town}
              options={towns.map((c) => ({ key: c, label: local(c) }))}
              onPick={setTown}
            />
          </>
        }
        search={{ label: tf("search"), value: search, onChange: setSearch, maxLength: 100 }}
      />

      {/* the party cards */}
      {dues.loading ? (
        <p className="mt-16 flex items-center justify-center gap-2 text-ivory/70">
          <Spinner /> {t("loading")}
        </p>
      ) : dues.loadFailed || !board ? (
        <p role="alert" className="mt-16 flex items-center justify-center gap-2">
          <CircleAlert className="size-4" aria-hidden /> {t("loadError")}
        </p>
      ) : list.length === 0 ? (
        <p className="mt-16 text-center text-ivory/70">{t(`empty.${kind}`)}</p>
      ) : shown.length === 0 ? (
        <p className="mt-16 text-center text-ivory/70">{tf("noMatch")}</p>
      ) : (
        <ul className={cn("grid gap-3 transition-opacity sm:grid-cols-3", dues.stale && "opacity-60")}>
          {shown.map((p) => (
            <DueTile key={p.partyId} kind={kind} party={p} status={statusOf(p)} />
          ))}
        </ul>
      )}
    </main>
  );
}
