"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { packLabel, titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";
import type { RouterOutputs } from "@repo/trpc/client";

import { ProductImage, productTitle } from "../../product/products/product-tile";

export type CountLine = RouterOutputs["inventory"]["stockCount"]["day"]["godowns"][number]["lines"][number];

// a counted line's pack size ("25 kg"), or nothing when the product can't be found
export const linePack = (l: CountLine) => (l.packSize !== null && l.packSizeCode ? packLabel(l.packSize, l.packSizeCode, l.packCount ?? 1) : null);

// the pack size, as one fixed chip
export function PackChip({ label }: { label: string }) {
  return <span className="tabular inline-grid min-h-7 w-fit place-items-center rounded-control bg-chestnut px-2.5 text-xs font-semibold text-ivory">{label}</span>;
}

// a counted product as a card, like a sale cart's: its pack size on top, the name and category | sub-category, the
// photo, then a small table: App and Counted under a Quantity heading, and under a line Difference (green at 0, red
// otherwise); `action` (a mismatch's Resolve,
// Record sale or purchase, or Resolved) last
export function CountCard({ line, action }: { line: CountLine; action?: ReactNode }) {
  const t = useTranslations("stock.count");
  const pack = linePack(line);
  const title = productTitle({ brand: line.brand ?? "", name: line.name });
  const kind = [line.categoryName, line.subCategoryName].filter(Boolean).map((v) => titleCase(v!)).join(" | ");
  const diff = line.countedQuantity - line.systemQuantity;
  const diffText = diff === 0 ? "0" : `${diff > 0 ? "+" : "−"}${Math.abs(diff).toLocaleString("en-IN")}`;
  return (
    <li className="flex min-w-0 flex-col gap-2 rounded-control border border-chestnut/15 p-2.5">
      {/* the pack size */}
      {pack && <PackChip label={pack} />}

      {/* the name, then category | sub-category */}
      <div className="min-w-0">
        <p className="truncate font-heading text-base font-bold leading-6" title={title}>
          {title}
        </p>
        <p className="truncate text-xs opacity-70" title={kind}>
          {kind}
        </p>
      </div>

      {/* the photo, one height at every width */}
      <ProductImage group={{ brand: line.brand ?? "" }} imageUrl={line.imageUrl} className="h-24 w-full aspect-auto! grid-rows-[100%]" />

      {/* the figures as a small table under a line: App and Counted with their Quantity, then under another line the
          Difference (green at 0, red otherwise) */}
      <table className="tabular mt-auto w-full border-t border-chestnut/15 text-xs">
        <thead>
          <tr className="text-chestnut/70">
            <th className="pb-1 pt-2 text-left font-normal">
              <span className="sr-only">{t("figure")}</span>
            </th>
            <th className="pb-1 pt-2 text-right font-semibold">{t("quantity")}</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="py-0.5">{t("app")}</td>
            <td className="py-0.5 text-right text-sm font-bold">{line.systemQuantity.toLocaleString("en-IN")}</td>
          </tr>
          <tr>
            <td className="py-0.5">{t("counted")}</td>
            <td className="py-0.5 text-right text-sm font-bold">{line.countedQuantity.toLocaleString("en-IN")}</td>
          </tr>
          <tr className="border-t border-chestnut/15">
            <td className="pt-1.5">{t("difference")}</td>
            <td className={cn("pt-1.5 text-right text-sm font-bold", diff === 0 ? "text-success" : "text-danger")}>{diffText}</td>
          </tr>
        </tbody>
      </table>

      {action}
    </li>
  );
}
