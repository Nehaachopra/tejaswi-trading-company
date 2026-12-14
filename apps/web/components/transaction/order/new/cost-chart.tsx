"use client";

import { useTranslations } from "next-intl";

import { HistoryChart } from "~/components/product/products/price-chart";
import { useCostHistory } from "~/providers/products";

// a purchase order's line: what one pack of this size cost with GST on its last 5 purchases, drawn as the
// Products page draws its price history. null: a new product not saved yet, never bought
export function CostChart({ productId }: { productId: string | null }) {
  const t = useTranslations("orders");
  const history = useCostHistory(productId);
  const points = (history.history?.costs ?? []).map((c) => ({ at: c.at, value: c.costAfterGst }));
  return (
    <HistoryChart
      pending={history.loading}
      points={points}
      empty={t("costHistoryEmpty")}
      summary={(price) => t("costHistorySummary", { price })}
      yAxis
    />
  );
}
