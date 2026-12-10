"use client";

import { useTranslations } from "next-intl";

import { useGroupMonths, useHeadMonths, useLedgerGroup } from "~/providers/accounts";

import type { Balance, Head } from "./balance";
import { HistoryChart } from "../product/products/price-chart";

type Group = Parameters<typeof useLedgerGroup>[0];

// a balance at each month end from 1 April to this month (as of today, last) as a smooth line, the usual way for its
// head counted up and the other way down
function MonthsLine({
  trend,
  loading,
  usual,
}: {
  trend: { day: string; balance: Balance }[] | undefined;
  loading: boolean;
  usual: "debit" | "credit";
}) {
  const t = useTranslations("accounts.party.ledgerHead");
  const points = (trend ?? []).map((d) => ({
    at: `${d.day}T12:00:00+05:30`,
    value: (d.balance.side === usual ? 1 : -1) * d.balance.amount,
  }));
  return (
    <section aria-label={t("title")}>
      <HistoryChart
        pending={loading}
        points={points}
        least={2}
        empty={t("empty")}
        summary={(latest) => t("summary", { amount: latest })}
        yAxis
        start
        monthly
        wide
      />
    </section>
  );
}

// a ledger group page's insights when its ledgers have no town (Bank loans, GST payable): the group's balance by month
export function GroupMonths({ master, usual }: { master: Group; usual: "debit" | "credit" }) {
  const read = useGroupMonths(master);
  return <MonthsLine trend={read.trend} loading={read.loading} usual={usual} />;
}

// a head page's insights (Income, Expense, Profit, Loss): the head's balance by month
export function HeadMonths({ head, usual }: { head: Head; usual: "debit" | "credit" }) {
  const read = useHeadMonths(head);
  return <MonthsLine trend={read.trend} loading={read.loading} usual={usual} />;
}
