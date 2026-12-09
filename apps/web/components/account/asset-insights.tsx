"use client";

import { useTranslations } from "next-intl";

import { PieLegend, type PiePart } from "~/components/ui/pie-legend";
import type { RouterOutputs } from "@repo/trpc/client";

type Head = RouterOutputs["accounts"]["overview"]["heads"][number];

// what an asset is worth to us: its balance when it's the usual way (debit), else nothing (an overdrawn bank, a
// customer paid ahead: no slice)
const worth = (b: { amount: number; side: "debit" | "credit" }) => (b.side === "debit" ? b.amount : 0);

// the Asset page's insights: a pie of where the assets sit by amount, a slice for each sub-group (Customers, Bank,
// Others ...) and one for all the ledgers directly under the head together (Other ledgers); the legend gives each in
// rupees and its share, then Total assets
export function AssetInsights({ head, loading }: { head: Head | undefined; loading: boolean }) {
  const t = useTranslations("accounts.overview");
  const ti = useTranslations("accounts.overview.assetInsights");

  const parts: PiePart[] = [];
  if (head) {
    // a slice per sub-group, then every ledger directly under the head (Cash, Stock, TDS, input GST, any the admin added)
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
