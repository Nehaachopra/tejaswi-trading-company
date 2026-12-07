"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { titleCase } from "~/lib/format";
import type { RouterOutputs } from "@repo/trpc/client";

import { PackChips } from "../../product/products/pack-chips";
import { ProductImage, productTitle } from "../../product/products/product-tile";

export type GodownProduct =
  RouterOutputs["inventory"]["stock"]["byGodown"][number]["products"][number];
type Pack = GodownProduct["packs"][number];

// a product in a godown, as its card shows it: the pack sizes on top (scrolling sideways when they overflow), then one
// row: the image, the name and category | sub-category, and the picked pack size's quantity with the word Quantity
// under it. The Move popup shows it with just the pack size being moved
export function ProductFace({
  group,
  packs,
  pack,
  onSelect,
  action,
}: {
  group: GodownProduct;
  // the chips shown (all of the product's, or only the one being moved)
  packs: Pack[];
  pack: Pack;
  onSelect: (productId: string) => void;
  // shown right of the pack sizes
  action?: ReactNode;
}) {
  const t = useTranslations("stock.godowns");

  // the name (brand first), and category | sub-category under it
  const details = (
    <div className="min-w-0">
      <p
        className="truncate font-heading text-base font-bold leading-6"
        title={productTitle(group)}
      >
        {productTitle(group)}
      </p>
      <p
        className="truncate text-xs text-chestnut/70"
        title={`${titleCase(group.categoryName)} | ${titleCase(group.subCategoryName)}`}
      >
        {titleCase(group.categoryName)} | {titleCase(group.subCategoryName)}
      </p>
    </div>
  );

  return (
    <>
      {/* pack sizes, the action on their right */}
      <PackChips
        packs={packs.map((p) => ({ ...p, isActive: true }))}
        selected={pack.productId}
        onSelect={onSelect}
        label={t("packSizes")}
        end={action}
      />

      {/* one row: the image, the name and category | sub-category, the quantity on the right */}
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5">
        <ProductImage
          group={group}
          imageUrl={pack.imageUrl}
          className="col-start-1 row-start-1 size-20 shrink-0 [&_span]:text-2xl"
        />
        <div className="col-start-2 row-start-1 min-w-0">{details}</div>
        <p className="col-start-3 row-start-1 flex flex-col items-end">
          <span className="tabular font-heading text-2xl font-bold leading-8">
            {pack.quantity.toLocaleString("en-IN")}
          </span>
          {/* the word Quantity under the number (the pack size is the picked chip) */}
          <span className="text-xs capitalize text-chestnut/70">{t("quantity")}</span>
        </p>
      </div>
    </>
  );
}
