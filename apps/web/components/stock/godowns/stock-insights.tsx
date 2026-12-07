"use client";

import { useTranslations } from "next-intl";

import type { RouterOutputs } from "@repo/trpc/client";

import { PieLegend } from "~/components/ui/pie-legend";
import { titleCase } from "~/lib/format";

type GodownStock = RouterOutputs["inventory"]["stock"]["byGodown"][number];

// the top of /stock: a pie of how the quantity is shared among the active godowns and offices (whatever the filters
// below), with its legend (each category's is on the Categories page's pie)
export function StockInsights({ stock, loading }: { stock: GodownStock[]; loading: boolean }) {
  const t = useTranslations("stock.insights");
  const tg = useTranslations("stock.godowns");

  // a pack size's quantity, every pack of a product added up
  const sumOf = (p: GodownStock["products"][number]) => p.packs.reduce((q, k) => q + k.quantity, 0);

  return (
    <section
      aria-label={t("label")}
      className="on-ivory rounded-control bg-ivory p-4 text-chestnut"
    >
      {/* how the quantity is shared among the godowns and offices, as a pie with its legend */}
      <div>
        <PieLegend
          parts={stock.map((g) => ({
            key: g.godownId,
            name: `${g.type === "office" ? tg("office") : tg("godown")} ${titleCase(g.godownName)}`,
            quantity: g.products.reduce((sum, p) => sum + sumOf(p), 0),
          }))}
          loading={loading}
          emptyText={t("empty")}
          otherLabel={t("other")}
          totalLabel={t("total")}
        />
      </div>
    </section>
  );
}
