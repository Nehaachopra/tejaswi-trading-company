"use client";

import { useTranslations } from "next-intl";

import { HistoryChart } from "~/components/product/products/price-chart";
import { useCostHistory } from "~/providers/products";

// a purchase's product details card (and its edit's): what one pack of this size cost with GST on its last 5 purchases, drawn as the
// Products page draws its price history. null: a new product not saved yet, never bought
export function CostChart({ productId }: { productId: string | null }) {
  const t = useTranslations("orders");
  const history = useCostHistory(productId);
  const points = (history.history?.costs ?? []).map((c) => ({ at: c.at, value: c.costAfterGst }));
  // on the left of the card, with room above and below it
  return (
    <div className="py-3">
      <HistoryChart
        start
        pending={history.loading}
        points={points}
        empty={t("costHistoryEmpty")}
        summary={(price) => t("costHistorySummary", { price })}
        yAxis
      />
    </div>
  );
}
