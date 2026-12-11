"use client";

import { ChevronDown } from "lucide-react";
import Link from "~/components/ui/app-link";
import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { packLabel, titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";
import type { RouterOutputs } from "@repo/trpc/client";

import { ProductImage, productTitle } from "../../product/products/product-tile";
import { FlowParts } from "../../transaction/shared/fold-group";

export type CountLine = RouterOutputs["inventory"]["stockCount"]["day"]["godowns"][number]["lines"][number];

// a counted line's pack size ("25 kg"), or nothing when the product can't be found
export const linePack = (l: CountLine) => (l.packSize !== null && l.packSizeCode ? packLabel(l.packSize, l.packSizeCode, l.packCount ?? 1) : null);

// the pack size, as one fixed chip
export function PackChip({ label }: { label: string }) {
  return <span className="tabular inline-grid min-h-7 w-fit place-items-center rounded-control bg-chestnut px-2.5 text-xs font-semibold text-ivory">{label}</span>;
}

// a counted product as a card, like a sale cart's: its pack size on top, the name and category | sub-category, the
// photo, then a small table: App, Counted and Resolved (a dropdown of how) under a Quantity heading, and under a line
// Difference left (green at 0, red otherwise); `action` (a mismatch's Resolve or Waiting) last
// a resolution made by recording a sale or purchase
const record = (r: CountLine["resolutions"][number]) => r.type === "sale" || r.type === "purchase";

export function CountCard({ line, action }: { line: CountLine; action?: ReactNode }) {
  const t = useTranslations("stock.count");
  const pack = linePack(line);
  const title = productTitle({ brand: line.brand ?? "", name: line.name });
  const kind = [line.categoryName, line.subCategoryName].filter(Boolean).map((v) => titleCase(v!)).join(" | ");
  // the difference still to resolve: 0 once resolved, less as parts of it are
  const diff = Math.sign(line.countedQuantity - line.systemQuantity) * line.left;
  const diffText = diff === 0 ? "0" : `${diff > 0 ? "+" : "−"}${Math.abs(diff).toLocaleString("en-IN")}`;
  const cleared = line.resolutions.reduce((a, r) => a + r.quantity, 0);
  const [open, setOpen] = useState(false);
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
      <table className="tabular w-full border-t border-chestnut/15 text-xs">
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
          {/* Resolved (once any is): how many, opening each reason and its quantity under it */}
          {line.resolutions.length > 0 && (
            <>
              <tr>
                <td colSpan={2} className="py-0.5">
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpen((o) => !o)}
                    className={cn("flex w-full items-center gap-1 text-left", line.resolved && "text-success")}
                  >
                    <span>{t("resolved")}</span>
                    <ChevronDown className={cn("size-3.5 shrink-0 transition-transform", open && "rotate-180")} aria-hidden />
                    <span className="flex-1 text-right text-sm font-bold">{cleared.toLocaleString("en-IN")}</span>
                  </button>
                </td>
              </tr>
              {/* opened: a flow from Resolved into each reason and how many, as a receipt's due and advance; the remarks under it */}
              {open && (
                <tr>
                  <td colSpan={2} className="pb-1">
                    <FlowParts
                      small
                      format={(n) => n.toLocaleString("en-IN")}
                      parts={line.resolutions.map((r, i) => {
                        return {
                          key: String(i),
                          amount: r.quantity,
                          label: (
                            <span className="flex min-w-0 flex-col leading-4">
                              <span className="truncate">{record(r) ? t(r.type === "sale" ? "viaSale" : "viaPurchase") : t(`reasons.${r.how}`)}</span>
                              {/* a sale or purchase: its ID under it, leading to it in History */}
                              {record(r) && (
                                <Link href={`/history/${r.transactionId}`} className="w-fit font-semibold underline underline-offset-2">
                                  {r.assignedId}
                                </Link>
                              )}
                            </span>
                          ),
                        };
                      })}
                    />
                    {line.resolutions.map((r, i) =>
                      r.remarks ? (
                        <p key={i} className="break-words pl-7 text-chestnut/80 opacity-70">
                          {record(r) ? t(r.type === "sale" ? "viaSale" : "viaPurchase") : t(`reasons.${r.how}`)}: {r.remarks}
                        </p>
                      ) : null,
                    )}
                  </td>
                </tr>
              )}
            </>
          )}
          <tr className="border-t border-chestnut/15">
            <td className="pt-1.5">{t("difference")}</td>
            <td className={cn("pt-1.5 text-right font-heading text-lg font-bold", diff === 0 ? "text-success" : "text-danger")}>{diffText}</td>
          </tr>
        </tbody>
      </table>

      {/* the action stays at the foot of the card; the table sits right under the photo */}
      <div className="mt-auto empty:hidden">{action}</div>
    </li>
  );
}
