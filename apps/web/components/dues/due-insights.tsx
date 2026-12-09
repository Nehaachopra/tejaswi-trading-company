"use client";

import { useTranslations } from "next-intl";

import { PieLegend } from "~/components/ui/pie-legend";

// a party's standing: something overdue, something due within NEAR_DAYS, or nothing due yet
export type DueStatus = "overdue" | "almost" | "notDue";
export const DUE_STATUSES: DueStatus[] = ["overdue", "almost", "notDue"];

// each standing's colour: red, amber, green
const STATUS_COLOUR: Record<DueStatus, string> = {
  overdue: "#b42318",
  almost: "#f79009",
  notDue: "#00b894",
};

// the top of /dues: a pie of how many parties are overdue, almost due and not due (of the type, town and search below);
// on a party's page, how much of its dues (₹, with prefix and its own total)
export function DueInsights({
  counts,
  loading,
  totalLabel,
  prefix,
}: {
  counts: Record<DueStatus, number>;
  loading: boolean;
  totalLabel?: string;
  prefix?: string;
}) {
  const t = useTranslations("dues.insights");
  const tf = useTranslations("dues.filters");
  return (
    <section aria-label={t("pieLabel")} className="on-ivory rounded-control bg-ivory p-4 text-chestnut">
      <PieLegend
        parts={DUE_STATUSES.map((s) => ({
          key: s,
          name: tf(s),
          quantity: counts[s],
          colour: STATUS_COLOUR[s],
        }))}
        loading={loading}
        emptyText={t("pieEmpty")}
        otherLabel=""
        totalLabel={totalLabel ?? t("pieTotal")}
        prefix={prefix}
        keepEmpty
      />
    </section>
  );
}
