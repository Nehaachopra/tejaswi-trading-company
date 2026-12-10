"use client";

import { useTranslations } from "next-intl";

import { useGroupMonths, useLedgerGroup } from "~/providers/accounts";

import { HistoryChart } from "../product/products/price-chart";

type Group = Parameters<typeof useLedgerGroup>[0];

// a ledger group page's insights when its ledgers have no town (Bank loans, GST payable): the group's balance at the end
// of each month from 1 April to this month (as of today, last) as a smooth line, the usual way for its head counted up
// and the other way down
export function GroupMonths({ master, usual }: { master: Group; usual: "debit" | "credit" }) {
  const t = useTranslations("accounts.party.ledgerHead");
  const read = useGroupMonths(master);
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
