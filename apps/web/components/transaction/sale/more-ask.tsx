"use client";

import { useTranslations } from "next-intl";

import { ConfirmDialog } from "~/components/ui/confirm-dialog";
import { packLabel, titleCase } from "~/lib/format";

import type { Pack, ProductGroup } from "../../product/products/product-tile";
import { PACK_TAG, ProductHead } from "../shared/product-details-card";
import type { useSaleEntry } from "./state";

type OrderLine = NonNullable<ReturnType<typeof useSaleEntry>["order"]>["lines"][number];

// more of an order's item than it still waits for: the item as the product details card shows it (the pack size, the
// photo with the name and category | sub-category beside it; of any brand: an empty photo and Any brand), then Want to dispatch, Ordered (once some of it has gone: Left on the order) and
// Difference, then whether to dispatch that many more. Yes goes on; Go back leaves the quantity to be changed
export function MoreAsk({
  open,
  item,
  product,
  left,
  quantity,
  onYes,
  onNo,
}: {
  open: boolean;
  item: OrderLine;
  // none: of any brand
  product: { group: ProductGroup; pack: Pack } | null;
  left: number;
  quantity: number;
  onYes: () => void;
  onNo: () => void;
}) {
  const t = useTranslations("transactions.sale");
  const row = (label: string, n: number) => (
    <span className="tabular flex items-baseline justify-between gap-4">
      <span>{label}</span>
      <b>{n.toLocaleString("en-IN")}</b>
    </span>
  );
  return (
    <ConfirmDialog
      open={open}
      mustAnswer
      tone="plain"
      sideBySide
      title={t("moreThanOrdered.title")}
      body={
        <div className="mt-2 flex flex-col gap-3 text-chestnut">
          <span className={PACK_TAG}>
            {packLabel(item.packSize, item.packSizeCode, item.packCount)}
          </span>
          {product ? (
            <ProductHead top group={product.group} pack={product.pack} />
          ) : (
            <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3">
              <div aria-hidden className="size-24 rounded-control bg-current/6" />
              <div className="min-w-0">
                <p className="font-heading text-base font-bold leading-6">{t("anyBrand.name")}</p>
                <p className="truncate text-xs opacity-70">
                  {titleCase(item.category)} | {titleCase(item.subCategory)}
                </p>
              </div>
            </div>
          )}
          <div className="flex flex-col gap-1">
            {row(t("moreThanOrdered.entered"), quantity)}
            {row(t(left === item.quantity ? "ordered" : "moreThanOrdered.left"), left)}
            <div className="mt-0.5 border-t border-chestnut/15 pt-1.5">
              {row(t("moreThanOrdered.difference"), quantity - left)}
            </div>
          </div>
          <p className="font-semibold">
            {t("moreThanOrdered.ask", { n: (quantity - left).toLocaleString("en-IN") })}
          </p>
        </div>
      }
      confirmLabel={t("moreThanOrdered.yes")}
      cancelLabel={t("moreThanOrdered.back")}
      busy={false}
      onConfirm={onYes}
      onCancel={onNo}
    />
  );
}
