"use client";

import { ChevronRight, CircleAlert, ClipboardCheck, Warehouse } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";

import { PAGE } from "~/components/ui/page-styles";
import { titleCase } from "~/lib/format";
import { useStockByGodown } from "~/providers/stock";

const indian = (n: number) => n.toLocaleString("en-IN");

// a part of stock as a wide ivory card: its icon with its name beside it, and an arrow on the right
const CARD = "on-ivory flex flex-col gap-3 rounded-control bg-ivory p-4 text-chestnut";
function CardTop({ icon: Icon, name }: { icon: typeof Warehouse; name: string }) {
  return (
    <span className="flex items-center gap-2.5">
      <Icon className="size-7 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1 pt-1 font-heading text-lg font-bold leading-none">{name}</span>
      <ChevronRight className="size-6 shrink-0" aria-hidden />
    </span>
  );
}

// /stock: the Stock card (its figures across every godown, then each category's quantity) and the Stock count card
export function StockHome() {
  const t = useTranslations("stock.home");
  const held = useStockByGodown();

  // the figures: active godowns, pack sizes held anywhere, every pack size's quantity added up
  const cards = held.stock ?? [];
  const groups = cards.flatMap((g) => g.products);
  const items = new Set(groups.flatMap((p) => p.packs.map((k) => k.productId))).size;
  const sumOf = (p: (typeof groups)[number]) => p.packs.reduce((q, k) => q + k.quantity, 0);
  const quantity = groups.reduce((sum, p) => sum + sumOf(p), 0);
  const figures = [
    { key: "godowns", value: cards.length },
    { key: "items", value: items },
    { key: "quantity", value: quantity },
  ] as const;

  // each category's quantity, largest first
  const byCategory = new Map<string, number>();
  for (const p of groups) byCategory.set(p.categoryName, (byCategory.get(p.categoryName) ?? 0) + sumOf(p));
  const categories = [...byCategory].sort((a, b) => b[1] - a[1]);
  const largest = categories[0]?.[1] ?? 0;

  return (
    <main className={`${PAGE} pb-16`}>
      <h1 className="sr-only">{t("title")}</h1>

      {held.loadFailed && (
        <p role="alert" className="mx-auto mb-4 flex w-full max-w-[26.25rem] items-center gap-2">
          <CircleAlert className="size-4" aria-hidden /> {t("loadError")}
        </p>
      )}

      {/* one column in the middle, about a phone's width on every screen: Stock, then Stock count under it */}
      <div className="mx-auto flex w-full max-w-[26.25rem] flex-col gap-3">
        {/* Stock: the figures, then the categories (four in view, the rest scroll inside) */}
        <Link href="/stock/godowns" className={CARD}>
          <CardTop icon={Warehouse} name={t("tiles.stock")} />

          <dl className="grid grid-cols-3">
            {figures.map((f, i) => (
              // the number on top, its name under it (the name stays first for screen readers)
              <div key={f.key} className={`flex flex-col-reverse ${i > 0 ? "border-l border-chestnut/20 pl-3" : "pr-3"}`}>
                <dt className="text-xs text-chestnut/70">{t(f.key)}</dt>
                <dd className="tabular font-heading text-2xl font-bold leading-8">{held.loading ? "–" : indian(f.value)}</dd>
              </div>
            ))}
          </dl>

          {categories.length > 0 && (
            <ul aria-label={t("categories")} className="flex max-h-[14.75rem] flex-col overflow-y-auto overscroll-contain border-t border-chestnut/15">
              {categories.map(([name, q]) => (
                <li key={name} className="flex shrink-0 flex-col gap-1.5 border-b border-chestnut/15 py-2.5 last:border-b-0">
                  <span className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate font-medium">{titleCase(name)}</span>
                    <span className="tabular font-semibold">{indian(q)}</span>
                  </span>
                  <span className="h-2 overflow-hidden rounded-full bg-chestnut/10">
                    <span className="block h-full rounded-full bg-chestnut" style={{ width: `${largest ? (q / largest) * 100 : 0}%` }} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Link>

        {/* Stock count: only its icon, arrow and name */}
        <Link href="/stock/count" className={CARD}>
          <CardTop icon={ClipboardCheck} name={t("tiles.count")} />
        </Link>
      </div>
    </main>
  );
}
