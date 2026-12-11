"use client";

import { CircleAlert } from "lucide-react";
import Link from "~/components/ui/app-link";
import { useTranslations } from "next-intl";

import { Spinner } from "~/components/ui/icons/spinner";
import { PAGE } from "~/components/ui/page-styles";
import { rupees, titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";
import { useTrialBalance } from "~/providers/accounts";
import type { RouterOutputs } from "@repo/trpc/client";

import { useLedgerName } from "../account/ledger-name";

type Row = RouterOutputs["accounts"]["trialBalance"]["rows"][number];
type Side = "debit" | "credit";

// the columns of one side from 768px: particulars, amount; and of a phone line: particulars, debit, credit
const sideCols = "grid grid-cols-[minmax(0,1fr)_8rem] items-center gap-3 px-4";
const phoneCols = "grid grid-cols-[minmax(0,1fr)_5.75rem_5.75rem] items-center gap-x-2 px-4";
// a debit line on a phone, where the two sides share one list; a credit line stays plain
const debitShade = "bg-chestnut/[0.045]";

// an amount in a phone column: the figure alone (the column says what it is), so a crore still fits
const figure = (amount: number) =>
  amount.toLocaleString("en-IN", {
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  });

// Statements → Trial balance, as a ledger reads: "Trial balance" on top, then Debit on the left and Credit on the
// right (from 768px), each with its particulars and amount, every ledger with a balance today on its balance's side;
// only the lines scroll, with both totals always in view at the foot. On phones a line per ledger with its amount
// under Debit or Credit. Tapping a ledger opens it
export function TrialBalance() {
  const t = useTranslations("statements.trialBalance");
  const read = useTrialBalance();
  const nameOf = useLedgerName();

  const sides = read.data
    ? {
        debit: read.data.rows.filter((r) => r.balance.today.side === "debit"),
        credit: read.data.rows.filter((r) => r.balance.today.side === "credit"),
      }
    : null;

  // a ledger's name, as a ledger's particulars show it: a party by its short name, then its full name
  const name = (r: Row) =>
    r.partyName && titleCase(r.partyName) !== nameOf(r) ? (
      <span className="flex min-w-0 gap-1.5 text-sm">
        <span className="shrink-0 font-semibold">{nameOf(r)}</span>
        <span className="truncate" title={titleCase(r.partyName)}>
          {titleCase(r.partyName)}
        </span>
      </span>
    ) : (
      <span className="truncate text-sm" title={nameOf(r)}>
        {nameOf(r)}
      </span>
    );

  return (
    <main className={`${PAGE} pb-16`}>
      <section className="on-ivory mt-3 flex max-h-[calc(100dvh-12rem)] min-h-80 flex-col overflow-hidden rounded-control bg-ivory text-chestnut lg:max-h-[calc(100dvh-8.75rem)]">
        {/* "Trial balance", as a ledger's name */}
        <header className="flex shrink-0 items-center border-b border-chestnut/15 p-4">
          <h1 className="min-w-0 truncate font-heading text-xl font-bold sm:p-3 md:text-2xl">{t("title")}</h1>
        </header>

        {read.loading ? (
          <p className="flex justify-center py-12 text-chestnut/70">
            <Spinner />
          </p>
        ) : !read.data || !sides ? (
          <p role="alert" className="flex items-center justify-center gap-2 py-12 text-sm">
            <CircleAlert className="size-4" aria-hidden /> {t("loadError")}
          </p>
        ) : (
          <>
            {/* phones: the column headings, the ledgers (the only part that scrolls), both totals */}
            <div className="flex min-h-0 flex-1 flex-col md:hidden">
              <div className={cn(phoneCols, "shrink-0 border-b border-chestnut/15 py-2 text-xs text-chestnut/70")}>
                <span>{t("particulars")}</span>
                <span className="text-right">{t("debit")}</span>
                <span className="text-right">{t("credit")}</span>
              </div>
              <ol className="min-h-0 flex-1 divide-y divide-chestnut/10 overflow-y-auto">
                {read.data.rows.map((r) => (
                  <li key={r.id}>
                    <Link
                      href={`/account/ledgers/${r.id}`}
                      className={cn(phoneCols, "py-2.5", r.balance.today.side === "debit" && debitShade)}
                    >
                      {name(r)}
                      <span
                        className={cn(
                          "tabular text-right text-sm font-semibold",
                          r.balance.today.side === "credit" && "col-start-3",
                        )}
                      >
                        {figure(r.balance.today.amount)}
                      </span>
                    </Link>
                  </li>
                ))}
                {read.data.rows.length === 0 && (
                  <li className="px-4 py-8 text-center text-sm text-chestnut/70">{t("empty")}</li>
                )}
              </ol>
              <p className={cn(phoneCols, "shrink-0 border-t-2 border-chestnut/30 bg-chestnut/10 py-3 font-semibold")}>
                <span className="text-sm">{t("total")}</span>
                <span className="tabular text-right text-sm font-bold">{figure(read.data.debit)}</span>
                <span className="tabular text-right text-sm font-bold">{figure(read.data.credit)}</span>
              </p>
            </div>

            {/* from 768px: Debit on the left, Credit on the right; the headings and totals stay put, the two sides
                scroll together between them */}
            <div className="hidden min-h-0 flex-1 flex-col md:flex">
              <div className="grid shrink-0 grid-cols-2 divide-x divide-chestnut/15 overflow-y-hidden border-b border-chestnut/15 [scrollbar-gutter:stable]">
                {(["debit", "credit"] as const).map((side: Side) => (
                  <div key={side}>
                    <h2 className="border-b border-chestnut/10 px-4 py-4 text-left font-heading text-base font-bold">
                      {t(side)}
                    </h2>
                    <div className={cn(sideCols, "py-2 text-xs text-chestnut/70")}>
                      <span>{t("particulars")}</span>
                      <span className="text-right">{t("amount")}</span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid min-h-0 flex-1 grid-cols-2 items-start divide-x divide-chestnut/15 overflow-y-auto [scrollbar-gutter:stable]">
                {(["debit", "credit"] as const).map((side: Side) => (
                  <ol key={side} className="min-h-full divide-y divide-chestnut/10">
                    {sides[side].map((r) => (
                      <li key={r.id}>
                        <Link href={`/account/ledgers/${r.id}`} className={cn(sideCols, "py-2.5 hover:bg-chestnut/5")}>
                          {name(r)}
                          <span className="tabular whitespace-nowrap text-right text-sm">
                            {rupees(r.balance.today.amount)}
                          </span>
                        </Link>
                      </li>
                    ))}
                    {sides[side].length === 0 && <li className="px-4 py-6 text-center text-chestnut/50">—</li>}
                  </ol>
                ))}
              </div>

              {/* the totals, at the foot of both sides */}
              <div className="grid shrink-0 grid-cols-2 divide-x divide-chestnut/15 overflow-y-hidden border-t-2 border-chestnut/30 [scrollbar-gutter:stable]">
                {(["debit", "credit"] as const).map((side: Side) => (
                  <p key={side} className="tabular flex justify-between px-4 py-2.5 font-heading text-base font-bold">
                    <span>{t("total")}</span>
                    <span>{rupees(read.data![side])}</span>
                  </p>
                ))}
              </div>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
