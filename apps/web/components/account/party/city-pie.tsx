"use client";

import { useTranslations } from "next-intl";

import { PieLegend, type PiePart } from "~/components/ui/pie-legend";
import { titleCase } from "~/lib/format";

type Side = "debit" | "credit";

// a ledger group page's insights (Customers, Customers & suppliers, Others, Suppliers): a pie of their balance by town,
// each town's parties together (those with no town as No town); only balances the usual way for the group count (what
// customers owe us, what we owe suppliers). The legend gives each in rupees and its share, then Total balance
export function CityPie({
  parties,
  usual,
  loading,
}: {
  parties: { city: string | null; balance: { today: { amount: number; side: Side } } }[];
  usual: Side;
  loading: boolean;
}) {
  const t = useTranslations("accounts.party.cityPie");
  const byTown = new Map<string, number>();
  for (const p of parties) {
    if (p.balance.today.side !== usual || p.balance.today.amount === 0) continue;
    const town = p.city ? titleCase(p.city) : "";
    byTown.set(town, (byTown.get(town) ?? 0) + p.balance.today.amount);
  }
  const parts: PiePart[] = [...byTown].map(([town, amount]) => ({
    key: town || "zz-none",
    name: town || t("noTown"),
    quantity: Math.round(amount * 100) / 100,
  }));

  return (
    <section aria-label={t("pieLabel")}>
      <PieLegend
        parts={parts}
        loading={loading}
        emptyText={t("pieEmpty")}
        otherLabel={t("more")}
        totalLabel={t("pieTotal")}
        prefix="₹"
      />
    </section>
  );
}
