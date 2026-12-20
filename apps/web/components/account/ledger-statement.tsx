"use client";

import { ArrowDown, ArrowRight, ArrowUp, ChevronDown, CircleAlert } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { useNavigate } from "~/lib/use-navigate";
import { Menu, MenuItem } from "~/components/ui/menu";
import { Spinner } from "~/components/ui/icons/spinner";
import { rupees, titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";
import { useLedgerStatement } from "~/providers/accounts";
import type { RouterOutputs } from "@repo/trpc/client";

import {
  type Balance,
  type Head,
  indiaDay,
  postDatedText,
  startOfIndiaDay,
  usualSide,
} from "./balance";
import { useLedgerName } from "./ledger-name";
import { SignedAmount } from "./signed-amount";

type Line = RouterOutputs["accounts"]["ledger"]["statement"]["lines"][number];

// the last 12 months in India, newest first, as "2026-11"
export function lastMonths() {
  const [y, m] = indiaDay(new Date()).split("-").map(Number) as [number, number];
  return Array.from({ length: 12 }, (_, i) => {
    const at = y * 12 + (m - 1) - i;
    return `${Math.floor(at / 12)}-${String((at % 12) + 1).padStart(2, "0")}`;
  });
}

// the month after one: "2026-12" → "2027-01"
const monthAfter = (month: string) => {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
};

// what a statement is read with: every entry, or one month's, and a search over number and remarks
export const statementInput = (ledgerId: string, month: string | null, search = "") => ({
  ledgerId,
  from: month ? startOfIndiaDay(`${month}-01`) : null,
  // up to the last moment of that month
  to: month ? new Date(startOfIndiaDay(`${monthAfter(month)}-01`).getTime() - 1) : null,
  types: [],
  minAmount: null,
  maxAmount: null,
  search,
});

// "October 2026", for a month as "2026-10"
export function useMonthName() {
  const format = useFormatter();
  return (month: string) =>
    format.dateTime(new Date(`${month}-15T12:00:00+05:30`), { month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
}

// a month's heading: a solid tint (so rows scrolling under it don't show through), stuck to the top of the entries
const monthBar =
  "sticky top-0 z-10 bg-[color-mix(in_srgb,var(--color-ivory)_90%,var(--color-chestnut))] px-4 py-1.5 text-xs font-semibold";

// a party's page: the column headings stuck right under the list bar, on a solid ivory so entries don't show through; under the
// list bar (z-20), so its dropdowns open over them
// (the ledger's name above them, stuck first; its height in --ledger-head-h)
const stuckHead = "sticky top-[calc(4rem+var(--list-bar-h,6rem))] z-10 rounded-t-control bg-ivory";
const stuck = "sticky top-[calc(4rem+var(--list-bar-h,6rem)+var(--ledger-head-h,0px))] z-10 bg-ivory";

// the columns of one side from 768px: day, particulars, amount; and of a phone line: day, particulars, debit, credit
const sideCols = "grid grid-cols-[2.5rem_minmax(0,1fr)_7rem] items-center gap-3 px-4";
// a debit entry on a phone, where the two sides share one list; a credit entry stays plain
const debitShade = "bg-chestnut/[0.045]";
// a phone line, like a paper ledger: day, particulars, then the amount under Debit or under Credit
const phoneCols = "grid grid-cols-[1.5rem_minmax(0,1fr)_5.25rem_5.25rem] items-center gap-x-2 px-4";

// an amount in a phone column: the figure alone (the column says what it is), so a crore still fits
const figure = (amount: number) =>
  amount.toLocaleString("en-IN", {
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  });

const chip = (on: boolean) =>
  cn(
    "min-h-9 shrink-0 rounded-control border px-3 text-sm transition-colors",
    on
      ? "border-chestnut bg-chestnut font-medium text-ivory"
      : "border-chestnut/50 hover:border-chestnut",
  );

// one row on a side of the ledger: the day, what it was, the amount (b/f and c/d carry no number and open nothing)
type Row = {
  key: string;
  at: Date | null;
  what: string;
  number: string | null;
  amount: number;
  opens: boolean;
  transactionId?: string;
  contras?: Line["contras"];
  // an edit's narration: "Being sale edited", "Being date changed in sale edit"
  note?: string | null;
};

// the day of the month and the month an entry falls in, in India
const indiaParts = (d: Date | string) => {
  const [y, m, dd] = indiaDay(d).split("-") as [string, string, string];
  return { month: `${y}-${m}`, day: Number(dd) };
};

// rows in runs by month (b/f and c/d, which have no day, in runs of their own without a heading), so each
// month's heading sticks only while its own month scrolls by and the next one pushes it away
function byMonth<T extends { at: Date | null }>(rows: T[]) {
  const runs: { month: string | null; key: string; rows: T[] }[] = [];
  for (const [i, r] of rows.entries()) {
    const month = r.at ? indiaParts(r.at).month : null;
    const last = runs[runs.length - 1];
    if (last && last.month === month && month !== null) last.rows.push(r);
    else runs.push({ month, key: month ?? `plain-${i}`, rows: [r] });
  }
  return runs;
}

// a ledger's statement, sized to the screen: its name and today's balance on top with the quick ranges, the
// column headings, then only the entries scroll, with the totals always in view at the foot. From 768px a
// two-sided ledger, Debit on the left and Credit on the right, both closing on the same total (the opening
// balance and the balance brought into a range read Balance b/f, the closing balance is carried down as
// Balance c/d); on phones a line per entry with its Debit or Credit amount in its own column. Long particulars
// end in "…" with the full text on hover. Filters (a search over number and remarks, an amount range, a
// custom date range) show only the matching entries, each side with the total of what's shown instead of b/f and
// c/d. The arrow beside an entry's number opens its transaction in History
export function LedgerStatement({
  ledgerId,
  name,
  head,
  balance,
  menu,
  filter,
  details,
}: {
  // under the name (a bank account's number and type)
  details?: React.ReactNode;
  // the month and search set by the page's list bar (a party's page): then the header holds only the ledger's name and today's balance
  filter?: { month: string | null; search: string };
  ledgerId: string;
  name: string;
  // the head it sits under, which signs its balance
  head: Head;
  balance: { today: Balance; postDated: Balance | null };
  // the ledger's own ⋯ menu, beside its balance
  menu?: React.ReactNode;
}) {
  const t = useTranslations("accounts.ledger");
  const nameOf = useLedgerName();
  const tt = useTranslations("accounts.types");
  const format = useFormatter();
  // a month picked from the dropdown, or every entry (null); the page's own when it sets them
  const [picked, setMonth] = useState<string | null>(null);
  const month = filter ? filter.month : picked;

  // the header's height, so the column headings stick right under it on a party's page
  const headRef = useRef<HTMLElement>(null);
  const [headHeight, setHeadHeight] = useState(0);
  useEffect(() => {
    const el = headRef.current;
    if (!el || !filter) return;
    const note = new ResizeObserver(() => setHeadHeight(el.offsetHeight));
    note.observe(el);
    return () => note.disconnect();
  }, [filter]);

  const read = useLedgerStatement(statementInput(ledgerId, month, filter?.search ?? ""));
  const narrowed = read.statement?.narrowed ?? null;

  // "October 2026" over each month's entries, which show only their day
  const monthName = (month: string) =>
    format.dateTime(new Date(`${month}-15T12:00:00+05:30`), {
      month: "long",
      year: "numeric",
      timeZone: "Asia/Kolkata",
    });
  const what = (l: Line) =>
    `${tt(l.type as Parameters<typeof tt>[0])}${l.isReversal ? ` (${t("reversal")})` : ""}`;
  // an edit's correction, or an entry an edit moved to a new day: its narration, the transaction's kind in it
  // (a correction made on a later day names that day: when the money really moved)
  const noteOf = (l: Line) => {
    if (l.editNote === null) return null;
    const kind = tt(l.type as Parameters<typeof tt>[0]).toLowerCase();
    if (l.editNote === "date_changed") return t("narration.dateChanged", { kind });
    const later = l.recordedOn !== indiaDay(l.dateTime);
    return later
      ? t("narration.editedOn", { kind, day: format.dateTime(new Date(`${l.recordedOn}T12:00:00+05:30`), { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) })
      : t("narration.edited", { kind });
  };
  // an entry's arrow opens its transaction in History
  // (while it opens, every arrow waits and the tapped one spins)
  const router = useNavigate();
  const [opening, setOpening] = useState<string | null>(null);
  const open = (transactionId: string) => {
    setOpening(transactionId);
    router.push(`/history/${transactionId}`);
  };
  const busy = (id: string | null | undefined) => router.navigating && id != null && opening === id;
  // an entry's number with a small arrow beside it, the only way to its transaction in History (the row itself isn't
  // tapped); while it opens, the arrow spins
  const numberWithOpen = (number: string, transactionId: string | undefined, className: string) => (
    <span className="flex min-w-0 items-center gap-1">
      <span className={cn("tabular min-w-0 truncate", className)}>{number}</span>
      {transactionId && (
        <button
          type="button"
          onClick={() => open(transactionId)}
          disabled={router.navigating}
          aria-label={t("openEntry", { number })}
          title={t("openEntry", { number })}
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-control text-chestnut/70 hover:bg-chestnut/10 hover:text-chestnut disabled:opacity-60"
        >
          {busy(transactionId) ? <Spinner className="size-3.5" /> : <ArrowRight className="size-3.5" aria-hidden />}
        </button>
      )}
    </span>
  );

  // every entry as a row; an opening balance reads as Balance b/f
  const rows = (read.statement?.lines ?? []).map((l) => {
    const opening = l.type === "opening_balance";
    return {
      key: l.id,
      at: new Date(l.dateTime),
      side: l.side,
      what: opening ? t("balanceBf") : what(l),
      number: opening ? null : l.assignedId,
      amount: l.amount,
      opens: !opening,
      transactionId: l.transactionId,
      contras: l.contras,
      note: noteOf(l),
    };
  });

  // the two sides: brought forward on its own side, each entry on its side, and the closing balance carried
  // down on the other side so both sides total the same
  const sides = (() => {
    if (!read.statement) return null;
    const { broughtForward: bf, closing } = read.statement;
    const debit: Row[] = [];
    const credit: Row[] = [];
    if (!narrowed && bf.amount !== 0)
      (bf.side === "debit" ? debit : credit).push({
        key: "bf",
        at: null,
        what: t("balanceBf"),
        number: null,
        amount: bf.amount,
        opens: false,
      });
    for (const r of rows) (r.side === "debit" ? debit : credit).push(r);
    if (!narrowed && closing.amount !== 0)
      (closing.side === "debit" ? credit : debit).push({
        key: "cd",
        at: null,
        what: t("balanceCd"),
        number: null,
        amount: closing.amount,
        opens: false,
      });
    const total = Math.max(
      ...[debit, credit].map((side) => side.reduce((sum, r) => sum + r.amount, 0)),
    );
    // the foot of each side: the balancing total, or (narrowed) what that side shows
    return {
      debit,
      credit,
      foot: narrowed
        ? { debit: narrowed.debit, credit: narrowed.credit }
        : { debit: total, credit: total },
    };
  })();

  // Debit or Credit with an arrow: up on the side that raises this ledger (debit for an asset, expense or loss; credit
  // for the rest), down on the side that lowers it
  const sideLabel = (side: "debit" | "credit") => {
    const up = side === usualSide(head);
    const Arrow = up ? ArrowUp : ArrowDown;
    return (
      <span className="inline-flex items-center gap-1">
        {t(side)}
        {/* thick, green going up and red going down */}
        <Arrow
          strokeWidth={3.25}
          className={cn("size-[1.1em] shrink-0", up ? "text-success" : "text-danger")}
          aria-hidden
        />
      </span>
    );
  };

  // the other side of an entry: each ledger (a party by its short name, then its full name), and how much when there's
  // more than one (one is the entry's own amount)
  // (`bare`: without the amounts, which a phone line puts in its amount column)
  const contraLines = (contras: Line["contras"] = [], bare = false) =>
    contras.map((c, i) => (
      <span key={`${c.name}-${i}`} className="tabular flex min-w-0 justify-between gap-2 text-sm">
        {c.partyName && titleCase(c.partyName) !== nameOf(c) ? (
          <span className="flex min-w-0 gap-1.5">
            <span className="shrink-0 font-semibold">{nameOf(c)}</span>
            <span className="truncate" title={titleCase(c.partyName)}>
              {titleCase(c.partyName)}
            </span>
          </span>
        ) : (
          <span className="truncate">{nameOf(c)}</span>
        )}
        {!bare && contras.length > 1 && <span className="shrink-0">{rupees(c.amount)}</span>}
      </span>
    ));

  // what an entry says: its number on top, then the other side of it; or b/f and c/d in italics
  const particulars = (r: Pick<Row, "what" | "number" | "opens" | "contras" | "note" | "transactionId">) =>
    r.opens ? (
      <span className="flex min-w-0 flex-col gap-0.5" title={`${r.what} · ${r.number}`}>
        {numberWithOpen(r.number ?? "", r.transactionId, "text-xs font-medium text-chestnut/70")}
        {contraLines(r.contras)}
        {/* an edit's narration, under the other side */}
        {r.note && <span className="text-xs italic text-chestnut/70">({r.note})</span>}
      </span>
    ) : (
      <span className="truncate pr-0.5 text-sm italic text-chestnut/70" title={r.what}>
        {r.what}
      </span>
    );

  return (
    // as tall as the screen allows below the header and the back link (and above the phone's bottom bar)
    // (on a party's page, under its list bar: as tall as its entries, scrolling with the page, the column headings stuck
    // under the list bar)
    <section
      className={cn(
        "on-ivory flex flex-col rounded-control bg-ivory text-chestnut",
        filter
          ? "min-h-0"
          : "max-h-[calc(100dvh-14rem)] min-h-80 overflow-hidden lg:max-h-[calc(100dvh-10.75rem)]",
      )}
      style={filter ? ({ "--ledger-head-h": `${headHeight}px` } as React.CSSProperties) : undefined}
    >
      {/* "Cash ledger" with today's balance beside it, then the quick ranges */}
      <header
        ref={headRef}
        className={cn(
          "flex shrink-0 flex-col gap-3 border-b border-chestnut/15 p-4 md:flex-row md:items-center md:gap-4",
          filter && stuckHead,
        )}
      >
        <div className="min-w-0 flex-1">
          <div className={cn("flex min-w-0 items-center gap-5", !filter && "sm:p-3")}>
            {/* every ledger's name starts each word with a capital (a short name in capitals stays as it is) */}
            <h2
              className="min-w-0 truncate font-heading text-xl font-bold md:text-2xl"
              title={t("titleOf", { name: titleCase(name) })}
            >
              {t("titleOf", { name: titleCase(name) })}
            </h2>
            {/* today's balance: beside the name, or (a party's page, its filters above) at the row's right end */}
            <SignedAmount
              balance={balance.today}
              head={head}
              badge
              className={cn("shrink-0 font-heading text-base font-bold md:px-3 md:py-1 md:text-xl", filter && "ml-auto")}
            />
            {menu && <div className="ml-auto shrink-0 md:ml-0">{menu}</div>}
          </div>
          {details}
          {!filter && balance.postDated && (
            <p className="tabular mt-1 text-sm text-chestnut/70">
              {t("postDated", { amount: postDatedText(balance.postDated, head) })}
            </p>
          )}
        </div>
        {/* every entry, or one month from the dropdown: on a phone two equal halves across the card under the name; from
            768px on the right. The month list opens from the button's right edge, so it stays inside the card */}
        {!filter && (
        <div className="grid grid-cols-2 gap-1.5 md:ml-auto md:flex">
          <button
            type="button"
            aria-pressed={month === null}
            onClick={() => setMonth(null)}
            className={cn(chip(month === null))}
          >
            {t("ranges.all")}
          </button>
          <div className="min-w-0">
            <Menu
              label={t("ranges.pick")}
              align="right"
              boxed
              // rounded with a full edge and the same height as All, filled once a month is picked
              triggerClassName={cn(
                chip(month !== null),
                "flex w-full items-center gap-1.5 md:w-auto",
              )}
              trigger={
                <>
                  <span className="truncate">{month ? monthName(month) : t("ranges.pick")}</span>
                  <ChevronDown className="size-4 shrink-0" aria-hidden />
                </>
              }
            >
              {(close) =>
                lastMonths().map((m) => (
                  <MenuItem
                    key={m}
                    selected={month === m}
                    onClick={() => {
                      setMonth(m);
                      close();
                    }}
                  >
                    {monthName(m)}
                  </MenuItem>
                ))
              }
            </Menu>
          </div>
        </div>
        )}
      </header>

      {read.loading ? (
        <p className="flex justify-center py-12 text-chestnut/70">
          <Spinner />
        </p>
      ) : !read.statement || !sides ? (
        <p role="alert" className="flex items-center justify-center gap-2 py-12 text-sm">
          <CircleAlert className="size-4" aria-hidden /> {t("loadError")}
        </p>
      ) : (
        <>
          {/* phones: the column headings, the entries (the only part that scrolls), the closing balance */}
          <div className="flex min-h-0 flex-1 flex-col md:hidden">
            <div
              className={cn(
                phoneCols,
                "shrink-0 border-b border-chestnut/15 py-2 text-xs text-chestnut/70",
                filter && stuck,
              )}
            >
              <span className="text-center">{t("day")}</span>
              <span>{t("particulars")}</span>
              <span className="flex justify-end">{sideLabel("debit")}</span>
              <span className="flex justify-end">{sideLabel("credit")}</span>
            </div>
            <ol className={cn("min-h-0 flex-1 divide-y divide-chestnut/10", !filter && "overflow-y-auto")}>
              {!narrowed && read.statement.broughtForward.amount !== 0 && (
                <li
                  className={cn(
                    phoneCols,
                    "py-2.5",
                    read.statement.broughtForward.side === "debit" && debitShade,
                  )}
                >
                  <span />
                  <span className="truncate pr-0.5 text-sm italic text-chestnut/70">
                    {t("balanceBf")}
                  </span>
                  <span
                    className={cn(
                      "tabular text-right text-sm text-chestnut/70",
                      read.statement.broughtForward.side === "credit" && "col-start-4",
                    )}
                  >
                    {figure(read.statement.broughtForward.amount)}
                  </span>
                </li>
              )}
              {byMonth(rows).map((run) => (
                <li key={run.key}>
                  {run.month && <p className={cn(monthBar, filter && "static")}>{monthName(run.month)}</p>}
                  <ol className="divide-y divide-chestnut/10">
                    {run.rows.map((item) => (
                      <li key={item.key}>
                        <div
                          className={cn(
                            phoneCols,
                            "w-full items-end py-2.5 text-left",
                            item.side === "debit" && debitShade,
                          )}
                        >
                          <span className="tabular self-start text-center font-heading text-lg font-bold">
                            {indiaParts(item.at).day}
                          </span>
                          {/* its number, then the other side of it; the amount on the last line, under Debit or Credit. A debit
                              entry is shaded. It starts level with the day, even when the amount column runs longer */}
                          <span className="flex min-w-0 flex-col gap-0.5 self-start">
                            {item.opens && item.number ? (
                              numberWithOpen(item.number, item.transactionId, "text-xs font-medium text-chestnut/70")
                            ) : (
                              <span className="tabular min-w-0 truncate pr-0.5 text-sm italic text-chestnut/70" title={item.what}>
                                {item.number ?? item.what}
                              </span>
                            )}
                            {item.contras?.length ? contraLines(item.contras, true) : null}
                            {item.note && <span className="text-xs italic text-chestnut/70">({item.note})</span>}
                          </span>
                          {/* the amount; with more than one account on the other side, each one's part first (level with
                              its name, under a gap as tall as the number), then the amount under a line */}
                          {(item.contras?.length ?? 0) > 1 ? (
                            <span
                              className={cn(
                                "tabular flex flex-col items-end gap-0.5 self-start text-right text-sm",
                                item.side === "credit" && "col-start-4",
                              )}
                            >
                              <span aria-hidden className="h-4" />
                              {item.contras!.map((c, i) => (
                                <span key={`${c.name}-${i}`} className="text-chestnut/70">
                                  {figure(c.amount)}
                                </span>
                              ))}
                              <span className="mt-0.5 border-t border-chestnut/30 pt-0.5 font-semibold">
                                {figure(item.amount)}
                              </span>
                            </span>
                          ) : (
                            <span
                              className={cn(
                                "tabular text-right text-sm",
                                item.opens && "font-semibold",
                                item.side === "credit" && "col-start-4",
                              )}
                            >
                              {figure(item.amount)}
                            </span>
                          )}
                        </div>
                      </li>
                    ))}
                  </ol>
                </li>
              ))}
              {rows.length === 0 && (
                <li className="px-4 py-8 text-center text-sm text-chestnut/70">{t("empty")}</li>
              )}
            </ol>
            {narrowed ? (
              <p
                className={cn(phoneCols, "shrink-0 border-t-2 border-chestnut/30 py-3 font-medium")}
              >
                <span className="col-span-2 text-sm">{t("shownTotal")}</span>
                <span className="tabular text-right text-sm font-bold">
                  {rupees(narrowed.debit)} Dr
                </span>
                <span className="tabular text-right text-sm font-bold">
                  {rupees(narrowed.credit)} Cr
                </span>
              </p>
            ) : (
              <p className="flex shrink-0 items-center justify-between gap-3 border-t-2 border-chestnut/30 bg-chestnut/10 px-4 py-3 font-semibold">
                <span>{t("closing")}</span>
                <SignedAmount
                  balance={read.statement.closing}
                  head={head}
                  className="font-heading text-base font-bold"
                />
              </p>
            )}
          </div>

          {/* from 768px: Debit on the left, Credit on the right; the headings and totals stay put, the two
              sides scroll together between them */}
          <div className="hidden min-h-0 flex-1 flex-col md:flex">
            <div
              className={cn(
                "grid shrink-0 grid-cols-2 divide-x divide-chestnut/15 border-b border-chestnut/15",
                filter ? stuck : "overflow-y-hidden [scrollbar-gutter:stable]",
              )}
            >
              {(["debit", "credit"] as const).map((side) => (
                <div key={side}>
                  <h3 className="border-b border-chestnut/10 px-4 py-4 text-left font-heading text-base font-bold">
                    {sideLabel(side)}
                  </h3>
                  <div className={cn(sideCols, "py-2 text-xs text-chestnut/70")}>
                    <span className="text-center">{t("day")}</span>
                    <span>{t("particulars")}</span>
                    <span className="text-right">{t("amount")}</span>
                  </div>
                </div>
              ))}
            </div>

            <div
              className={cn(
                "grid min-h-0 flex-1 grid-cols-2 items-start divide-x divide-chestnut/15",
                !filter && "overflow-y-auto [scrollbar-gutter:stable]",
              )}
            >
              {(["debit", "credit"] as const).map((side) => (
                <ol key={side} className="min-h-full divide-y divide-chestnut/10">
                  {byMonth(sides[side]).map((run) => (
                    <li key={run.key}>
                      {run.month && <p className={cn(monthBar, filter && "static")}>{monthName(run.month)}</p>}
                      <ol className="divide-y divide-chestnut/10">
                        {run.rows.map((r) => (
                          <li key={r.key}>
                            {/* the balance carried down stands out: a tint, in bold */}
                            <div
                              className={cn(
                                sideCols,
                                "w-full py-2.5 text-left",
                                r.key === "cd" &&
                                  "bg-chestnut/10 font-semibold [&_*]:not-italic [&_*]:text-chestnut",
                              )}
                            >
                              <span className="tabular self-start text-center font-heading text-base font-bold">
                                {r.at ? indiaParts(r.at).day : ""}
                              </span>
                              {particulars(r)}
                              {/* the amount sits level with the last account, set apart from their amounts by a line */}
                              <span
                                className={cn(
                                  "tabular whitespace-nowrap text-right text-sm",
                                  r.opens
                                    ? "flex items-end justify-end self-stretch border-l border-chestnut/15 pl-3"
                                    : "text-chestnut/70",
                                )}
                              >
                                {rupees(r.amount)}
                              </span>
                            </div>
                          </li>
                        ))}
                      </ol>
                    </li>
                  ))}
                  {sides[side].length === 0 && (
                    <li className="px-4 py-6 text-center text-chestnut/50">—</li>
                  )}
                </ol>
              ))}
            </div>

            {/* the totals, at the foot of both sides */}
            <div className="grid shrink-0 grid-cols-2 divide-x divide-chestnut/15 border-t-2 border-chestnut/30 overflow-y-hidden [scrollbar-gutter:stable]">
              {(["debit", "credit"] as const).map((side) => (
                <p
                  key={side}
                  className="tabular flex justify-between px-4 py-2.5 font-heading text-base font-bold"
                >
                  <span>{narrowed ? t("shownTotal") : t("total")}</span>
                  <span>{rupees(sides.foot[side])}</span>
                </p>
              ))}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
