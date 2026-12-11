"use client";

import { useTranslations } from "next-intl";

import { PieLegend } from "~/components/ui/pie-legend";

// a count's insights: a pie of what is counted (godowns on today's count, pack sizes on a godown's) against what is
// not counted yet, with its legend; emptyText when there is nothing to count
export function CountInsights({ counted, total, emptyText }: { counted: number; total: number; emptyText: string }) {
  const t = useTranslations("stock.count.take");
  const tb = useTranslations("stock.count.take.bar");
  const ti = useTranslations("stock.insights");

  return (
    <PieLegend
      parts={[
        { key: "counted", name: t("statusCounted"), quantity: counted, colour: "#00b894" },
        {
          key: "notCounted",
          name: tb("notStarted"),
          quantity: total - counted,
          colour: "color-mix(in srgb, var(--color-chestnut) 25%, transparent)",
        },
      ]}
      loading={false}
      keepEmpty
      emptyText={emptyText}
      otherLabel={ti("other")}
      totalLabel={ti("total")}
    />
  );
}
