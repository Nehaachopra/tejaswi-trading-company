"use client";

import { useTranslations } from "next-intl";

import { PieLegend } from "~/components/ui/pie-legend";
import { titleCase } from "~/lib/format";
import { useStockByGodown } from "~/providers/stock";

// the top of the Categories page, as the Stock page's insights: a pie of how much stock each category holds across
// every active godown, the legend on its right
export function CategoryPie() {
  const t = useTranslations("products.categories.insights");
  const held = useStockByGodown();

  // each category's quantity
  const byCategory = new Map<string, number>();
  for (const p of (held.stock ?? []).flatMap((g) => g.products))
    byCategory.set(
      p.categoryName,
      (byCategory.get(p.categoryName) ?? 0) + p.packs.reduce((q, k) => q + k.quantity, 0),
    );

  return (
    <section
      aria-label={t("label")}
      className="on-ivory rounded-control bg-ivory p-4 text-chestnut"
    >
      <PieLegend
        parts={[...byCategory].map(([n, q]) => ({ key: n, name: titleCase(n), quantity: q }))}
        loading={held.loading}
        emptyText={held.loadFailed ? t("loadError") : t("empty")}
        otherLabel={t("other")}
        totalLabel={t("total")}
      />
    </section>
  );
}
