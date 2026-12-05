"use client";

import { useTranslations } from "next-intl";

import { packLabel, titleCase } from "~/lib/format";
import type { RouterOutputs } from "@repo/trpc/client";

import { PackChips } from "../../product/products/pack-chips";
import { ProductImage, productTitle } from "../../product/products/product-tile";

export type GodownProduct = RouterOutputs["inventory"]["stock"]["byGodown"][number]["products"][number];
type Pack = GodownProduct["packs"][number];

// a product in a godown, as its card shows it: the pack sizes on top (scrolling sideways when they overflow), then one
// row: the image, the name and category | sub-category, and the picked pack size's quantity with that pack size under
// it. A godown's product card adds Move under it; the Move popup shows it with just the pack size being moved
export function ProductFace({
  group,
  packs,
  pack,
  onSelect,
  showQuantity = true,
}: {
  group: GodownProduct;
  // off while counting (a blind count): no quantity on the right
  showQuantity?: boolean;
  // the chips shown (all of the product's, or only the one being moved)
  packs: Pack[];
  pack: Pack;
  onSelect: (productId: string) => void;
}) {
  const t = useTranslations("stock.godowns");
  return (
    <>
      {/* pack sizes */}
      <PackChips packs={packs.map((p) => ({ ...p, isActive: true }))} selected={pack.productId} onSelect={onSelect} label={t("packSizes")} />

      {/* one row: the image, the name and category | sub-category, the quantity and its pack size on the right */}
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5">
        <ProductImage group={group} imageUrl={pack.imageUrl} className="col-start-1 row-start-1 size-20 shrink-0 [&_span]:text-2xl" />
        <div className="col-start-2 row-start-1 min-w-0">
          <p className="truncate font-heading text-base font-bold leading-6" title={productTitle(group)}>
            {productTitle(group)}
          </p>
          <p className="truncate text-xs text-chestnut/70" title={`${titleCase(group.categoryName)} | ${titleCase(group.subCategoryName)}`}>
            {titleCase(group.categoryName)} | {titleCase(group.subCategoryName)}
          </p>
        </div>
        {showQuantity && (
          <p className="col-start-3 row-start-1 flex flex-col items-end">
            <span className="tabular font-heading text-2xl font-bold leading-8">{pack.quantity.toLocaleString("en-IN")}</span>
            <span className="tabular text-xs text-chestnut/70">{packLabel(pack.packSize, pack.packSizeCode, pack.packCount)}</span>
          </p>
        )}
      </div>
    </>
  );
}
