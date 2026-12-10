"use client";

import { useTranslations } from "next-intl";

import { useLedgerTrend } from "~/providers/accounts";

import { HistoryChart } from "../product/products/price-chart";

// a ledger page's insights: its balance at the end of each month from 1 April (the financial year's start) as a smooth
// line (this month's as of today, last), the
// usual way for its head counted up (what a customer owes us, what we owe a supplier) and the other way down
export function BalanceTrend({ ledgerId, usual }: { ledgerId: string; usual: "debit" | "credit" }) {
  const t = useTranslations("accounts.party.ledgerHead");
  const read = useLedgerTrend(ledgerId);
  const points = (read.trend ?? []).map((d) => ({
    at: `${d.day}T12:00:00+05:30`,
    value: (d.balance.side === usual ? 1 : -1) * d.balance.amount,
  }));
  return (
    <section aria-label={t("title")}>
      <HistoryChart
        pending={read.loading}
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
