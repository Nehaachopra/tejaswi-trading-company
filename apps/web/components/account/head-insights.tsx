"use client";

import { useTranslations } from "next-intl";

import { PieLegend, type PiePart } from "~/components/ui/pie-legend";
import type { RouterOutputs } from "@repo/trpc/client";

import { usualSide } from "./balance";

type Head = RouterOutputs["accounts"]["overview"]["heads"][number];

// the Asset and Liability pages' insights: a pie of where the head's balance sits by amount, a slice for each sub-group
// (Customers, Bank, Suppliers, GST payable ...) and one for all the ledgers directly under the head together (Other
// ledgers); the legend gives each in rupees and its share, then Total assets or Total liabilities
export function HeadInsights({ head, loading }: { head: Head | undefined; loading: boolean }) {
  const t = useTranslations("accounts.overview");
  const ti = useTranslations(head?.head === "liability" ? "accounts.overview.liabilityInsights" : "accounts.overview.assetInsights");
  // what each counts for: its balance when it's the head's usual way (debit for an asset, credit for a liability),
  // else nothing (an overdrawn bank, a customer paid ahead: no slice)
  const worth = (b: { amount: number; side: "debit" | "credit" }) => (head && b.side === usualSide(head.head) ? b.amount : 0);

  const parts: PiePart[] = [];
  if (head) {
    // a slice per sub-group, then every ledger directly under the head (Cash, Stock, TDS, Capital, any the admin added)
    // as one
    for (const m of head.masters) parts.push({ key: m.key, name: t(`masters.${m.key}`), quantity: worth(m.total) });
    const rest = head.ledgers.reduce((sum, l) => sum + worth(l.balance.today), 0);
    parts.push({ key: "zz-ledgers", name: ti("otherLedgers"), quantity: rest });
  }

  return (
    <section aria-label={ti("pieLabel")}>
      <PieLegend
        parts={parts}
        loading={loading}
        emptyText={ti("pieEmpty")}
        otherLabel={ti("more")}
        totalLabel={ti("pieTotal")}
        prefix="₹"
      />
    </section>
  );
}
