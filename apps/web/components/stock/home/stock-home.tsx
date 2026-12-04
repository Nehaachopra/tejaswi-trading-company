"use client";

import { CircleAlert, ClipboardCheck, Warehouse } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";

import { HUB_GRID, HUB_TILE, PAGE } from "~/components/ui/page-styles";
import { useStockByGodown } from "~/providers/stock";

// the two parts of stock, as tiles like Home's
const TILES = [
  { key: "stock", icon: Warehouse, href: "/stock/godowns" },
  { key: "count", icon: ClipboardCheck, href: "/stock/count" },
] as const;

const indian = (n: number) => n.toLocaleString("en-IN");

// /stock: the figures across every godown (how many godowns, items, total quantity), then a tile for each part
export function StockHome() {
  const t = useTranslations("stock.home");
  const held = useStockByGodown();

  // the figures: active godowns, pack sizes held anywhere, and every pack size's quantity added up
  const cards = held.stock ?? [];
  const items = new Set(cards.flatMap((g) => g.products.flatMap((p) => p.packs.map((k) => k.productId)))).size;
  const quantity = cards.reduce((sum, g) => sum + g.products.reduce((s, p) => s + p.packs.reduce((q, k) => q + k.quantity, 0), 0), 0);
  const figures = [
    { key: "godowns", value: cards.length },
    { key: "items", value: items },
    { key: "quantity", value: quantity },
  ] as const;

  return (
    <main className={`${PAGE} flex flex-col gap-6 pb-16`}>
      <h1 className="sr-only">{t("title")}</h1>

      {/* the figures: Godowns alone on top on a phone, Items and Total quantity under it; one row from sm */}
      {held.loadFailed ? (
        <p role="alert" className="flex items-center gap-2">
          <CircleAlert className="size-4" aria-hidden /> {t("loadError")}
        </p>
      ) : (
        <dl className="grid grid-cols-2 gap-y-4 sm:flex sm:w-fit sm:gap-y-0">
          {figures.map((f, i) => (
            <div
              key={f.key}
              className={
                i === 0
                  ? "col-span-2 sm:pr-8"
                  : i === 1
                    ? "border-t border-ivory/25 pt-4 sm:border-l sm:border-t-0 sm:px-8 sm:pt-0"
                    : "border-l border-t border-ivory/25 pl-4 pt-4 sm:pl-8 sm:pt-0 sm:border-t-0"
              }
            >
              <dt className="text-sm text-ivory/70">{t(f.key)}</dt>
              <dd className="font-heading text-3xl font-bold tabular-nums">{held.loading ? "–" : indian(f.value)}</dd>
            </div>
          ))}
        </dl>
      )}

      {/* Stock, Stock count */}
      <ul className={HUB_GRID}>
        {TILES.map((k) => (
          <li key={k.key}>
            <Link href={k.href} className={`on-ivory ${HUB_TILE}`}>
              <k.icon className="size-7" aria-hidden />
              {t(`tiles.${k.key}`)}
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
