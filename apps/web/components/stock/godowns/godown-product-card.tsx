"use client";

import { ArrowRightLeft, Box } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { ICON_BUTTON } from "~/components/ui/page-styles";
import { packLabel } from "~/lib/format";

import { productTitle, TileTop } from "../../product/products/product-tile";

import type { GodownProduct } from "./product-face";

// one product inside a godown, a copy of its card on Products: pack sizes on top, the name and category |
// sub-category, the photo, then the picked pack size's quantity with Move beside it (where Products has price + pencil)
export function GodownProductCard({
  group,
  canMove,
  onMove,
}: {
  group: GodownProduct;
  canMove: boolean;
  onMove: (productId: string) => void;
}) {
  const t = useTranslations("stock.godowns");
  const [selected, setSelected] = useState(group.packs[0]!.productId);
  // every pack size in a godown is in use, so no chip is dashed
  const shown = useMemo(() => ({ ...group, packs: group.packs.map((p) => ({ ...p, isActive: true })) }), [group]);
  const pack = shown.packs.find((p) => p.productId === selected) ?? shown.packs[0]!;
  const name = `${productTitle(group)} ${packLabel(pack.packSize, pack.packSizeCode, pack.packCount)}`;

  return (
    <li className="on-ivory flex min-w-0 flex-col gap-2 rounded-control border border-chestnut/20 p-2.5">
      <TileTop group={shown} pack={pack} onPack={setSelected} />

      {/* the picked pack size's quantity behind a sack, and Move for it */}
      <div className="flex items-center justify-center">
        <div className="flex flex-1 items-center justify-center gap-1.5 truncate rounded-lg bg-chestnut py-1 tabular font-heading text-xl font-semibold text-ivory">
          {/* a sack before the count, as ₹ comes before a price */}
          <Box className="size-3.5" />
          {pack.quantity.toLocaleString("en-IN")}
        </div>
        {canMove && (
          <button
            type="button"
            onClick={() => onMove(pack.productId)}
            aria-haspopup="dialog"
            aria-label={`${t("moveThis")}: ${name}`}
            title={t("moveThis")}
            className={`${ICON_BUTTON} p-2`}
          >
            <ArrowRightLeft className="size-4" aria-hidden />
          </button>
        )}
      </div>
    </li>
  );
}
