"use client";

import { useTranslations } from "next-intl";

import { titleCase } from "~/lib/format";
import { ConfirmDialog } from "~/components/ui/confirm-dialog";

import { PackChips } from "../../product/products/pack-chips";
import { type Pack, type ProductGroup, ProductImage, productTitle } from "../../product/products/product-tile";

// over a product details card, when packs placed in a godown that's now being counted stop Add, Next or Save: did they
// leave it (or come into it) before its count began? The title asks it; then the pack size, the photo on the left with
// the name and category | sub-category beside it, and the question with how many and where. Yes keeps them (the save
// says so); No starts them again
export function BeforeCountAsk({
  open,
  godown,
  office = false,
  group,
  pack,
  packs,
  way,
  onYes,
  onNo,
}: {
  open: boolean;
  godown: string;
  office?: boolean;
  group: ProductGroup;
  pack: Pack;
  packs: number;
  // out: packs leaving it (a sale, a drawing, a replacement sent); in: packs going into it (a purchase, a return)
  way: "out" | "in";
  onYes: () => void;
  onNo: () => void;
}) {
  const t = useTranslations("transactions.sale");
  const tg = useTranslations("stock.godowns");
  const kind = office ? "office" : "godown";
  return (
    <ConfirmDialog
      open={open}
      tone="plain"
      sideBySide
      // (answered, never dismissed)
      mustAnswer
      title={t(way === "out" ? "beforeCount.titleOut" : "beforeCount.titleIn")}
      body={
        <div className="mt-2 flex flex-col gap-3 text-chestnut">
          {/* the pack size */}
          <PackChips packs={[{ ...pack, isActive: true }]} selected={pack.productId} onSelect={() => undefined} label={tg("packSizes")} />
          {/* the photo on the left, the name and category | sub-category beside it */}
          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3">
            <ProductImage group={group} imageUrl={pack.imageUrl} className="size-16 shrink-0 [&_span]:text-xl" />
            <div className="min-w-0">
              <p className="break-words font-heading text-base font-bold leading-6">{productTitle(group)}</p>
              <p className="truncate text-xs opacity-70">
                {titleCase(group.categoryName)} | {titleCase(group.subCategoryName)}
              </p>
            </div>
          </div>
          {/* how many, and where */}
          <p className="text-sm">
            {t(way === "out" ? "beforeCount.askOut" : "beforeCount.askIn", { packs: packs.toLocaleString("en-IN"), godown, kind })}
          </p>
        </div>
      }
      confirmLabel={t(way === "out" ? "beforeCount.yesOut" : "beforeCount.yesIn")}
      cancelLabel={t("beforeCount.no")}
      busy={false}
      onConfirm={onYes}
      onCancel={onNo}
    />
  );
}
