"use client";

import { useTranslations } from "next-intl";

import { PieLegend } from "~/components/ui/pie-legend";
import { titleCase } from "~/lib/format";

import type { GodownProduct } from "./product-face";

// the top of /stock/<godown>: a pie of how the godown's quantity is shared among the categories it holds (whatever the
// filters below), with its legend, as the Stock page's insights card
export function GodownInsights({ products, loading }: { products: GodownProduct[]; loading: boolean }) {
  const t = useTranslations("stock.insights");

  // each category's quantity: every pack size of every product in it, added up
  const byCategory = new Map<string, number>();
  for (const p of products) {
    const quantity = p.packs.reduce((q, k) => q + k.quantity, 0);
    byCategory.set(p.categoryName, (byCategory.get(p.categoryName) ?? 0) + quantity);
  }

  return (
    <section aria-label={t("label")} className="on-ivory rounded-control bg-ivory p-4 text-chestnut">
      <PieLegend
        parts={[...byCategory].map(([name, quantity]) => ({ key: name, name: titleCase(name), quantity }))}
        loading={loading}
        emptyText={t("empty")}
        otherLabel={t("other")}
        totalLabel={t("total")}
      />
    </section>
  );
}
