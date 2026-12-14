"use client";

import { useTranslations } from "next-intl";

import { Spinner } from "~/components/ui/icons/spinner";
import { Sheet } from "~/components/ui/sheet";
import { titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";
import { useProducts } from "~/providers/products";

import type { ProductGroup } from "../products/product-tile";
import { PackBar } from "../../transaction/shared/pack-bar";

// each sub-category's packs, every brand and pack size together: how many are free to sell and how many are held for
// sale orders. An order names no brand, it holds its quantity from the pack size, so what's free is asked of each pack size once
// (`sizeFree`, the same on each of its brands; below 0: none) and the rest is reserved. Active products only
function bySubCategory(products: ProductGroup[]) {
  const subs = new Map<string, { id: string; name: string; total: number; free: Map<string, number> }>();
  for (const g of products) {
    const sub = subs.get(g.subCategoryId) ?? { id: g.subCategoryId, name: g.subCategoryName, total: 0, free: new Map<string, number>() };
    for (const p of g.packs) {
      sub.total += p.quantity;
      sub.free.set(`${p.packSize}|${p.packSizeCode}|${p.packCount}`, Math.max(0, p.sizeFree));
    }
    subs.set(sub.id, sub);
  }
  return [...subs.values()]
    .map(({ free, ...s }) => ({ ...s, reserved: s.total - [...free.values()].reduce((a, n) => a + n, 0) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// the table's columns: the sub-category, the bar (Reserved at its left, Unreserved at its right), the total
const columns = "col-span-3 grid grid-cols-subgrid items-center";

// a category's quantities (from Quantity beside its heading), a row for each of its sub-categories, whatever the page's
// filters and search show. Nothing to type: a tap outside or Escape closes it too
export function CategoryQuantities({ category, onClose }: { category: { id: string; name: string }; onClose: () => void }) {
  const t = useTranslations("products.items");
  const tc = useTranslations("products.categories");
  const tb = useTranslations("transactions.sale.packBar");
  const { products, loading, loadFailed } = useProducts({ categoryId: category.id, includeInactive: false });
  const rows = bySubCategory(products ?? []);
  return (
    <Sheet popup dismissible open title={titleCase(category.name)} closeLabel={t("close")} onClose={onClose}>
      <div className="overflow-y-auto px-5 py-5">
        {loading ? (
          <p className="flex items-center justify-center gap-2 py-6 text-sm opacity-70">
            <Spinner /> {t("loading")}
          </p>
        ) : loadFailed ? (
          <p role="alert" className="py-6 text-center text-sm">
            {t("loadError")}
          </p>
        ) : rows.length === 0 ? (
          <p className="py-6 text-center text-sm opacity-70">{tc("noProducts")}</p>
        ) : (
          <ul className="tabular grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] gap-x-3 text-sm">
            <li className={cn(columns, "border-b border-chestnut/15 pb-1 text-xs font-semibold")}>
              <span className="opacity-60">{t("subCategory")}</span>
              <span className="flex justify-between gap-2 opacity-60">
                <span>{tb("reserved")}</span>
                <span>{tb("unreserved")}</span>
              </span>
              <span className="text-right opacity-60">{t("totalQuantity")}</span>
            </li>
            {rows.map((r) => (
              <li key={r.id} className={cn(columns, "py-2.5 [&+&]:border-t [&+&]:border-chestnut/15")}>
                <span className="font-semibold [overflow-wrap:anywhere]">{titleCase(r.name)}</span>
                {/* (none at all: no bar, only the 0) */}
                {r.total > 0 ? (
                  <PackBar bare way="reserved" total={r.total} added={r.reserved} totalLabel={t("totalQuantity")} />
                ) : (
                  <span />
                )}
                <b className="text-right font-heading text-lg">{r.total.toLocaleString("en-IN")}</b>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Sheet>
  );
}
