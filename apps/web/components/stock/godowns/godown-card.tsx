"use client";

import { ArrowRightLeft, Pencil, Wheat } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { SackIcon } from "~/components/ui/icons/sack-icon";
import { ICON_BUTTON } from "~/components/ui/page-styles";
import { packLabel } from "~/lib/format";
import type { RouterOutputs } from "@repo/trpc/client";

import { productTitle, TileTop } from "../../product/products/product-tile";

import { GODOWN_TAG, GodownShell } from "./godown-shell";
import type { GodownProduct } from "./product-face";

type GodownStock = RouterOutputs["inventory"]["stock"]["byGodown"][number];

// one product inside a godown, a copy of its card on Products: pack sizes on top, the name and category |
// sub-category, the photo, then the picked pack size's quantity with Move beside it (where Products has price + pencil)
function GodownProductCard({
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
      <div className="flex items-center justify-center gap-2">
        <div className="flex flex-1 items-center justify-center gap-1.5 truncate rounded-lg bg-chestnut py-1 tabular font-heading text-xl font-semibold text-ivory">
          {/* a sack before the count, as ₹ comes before a price */}
          <Wheat className="size-1 shrink-0" />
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

// one godown on its own page (/stock/<id>): the shared godown card with its tags (Main, Office, Being counted, Inactive), the
// admin's Edit in the corner, and its products with Move
export function GodownCard({
  godown,
  shown,
  isActive,
  isAdmin,
  onEdit,
  onMove,
}: {
  godown: GodownStock;
  // the products a search left (the header still counts all of them)
  shown: GodownProduct[];
  isActive: boolean;
  isAdmin: boolean;
  onEdit: () => void;
  onMove: (productId: string) => void;
}) {
  const t = useTranslations("stock.godowns");
  // every pack size's quantity in it, added up
  const quantity = godown.products.reduce(
    (sum, p) => sum + p.packs.reduce((q, k) => q + k.quantity, 0),
    0,
  );

  return (
    <GodownShell
      id={godown.godownId}
      name={godown.godownName}
      isActive={isActive}
      // stuck under the page header till its last product row; the page holds only it, so always open
      stickTop="top-16"
      collapsible={false}
      items={godown.productCount}
      quantity={quantity}
      tags={
        <>
          {/* the main godown: returned items go into it */}
          {godown.isMain && <span className={GODOWN_TAG}>{t("main")}</span>}
          {/* an office says so; a godown needs no tag */}
          {godown.type === "office" && <span className={GODOWN_TAG}>{t("office")}</span>}
          {godown.beingCounted && <span className={GODOWN_TAG}>{t("beingCounted")}</span>}
          {!isActive && <span className={GODOWN_TAG}>{t("inactive")}</span>}
        </>
      }
      corner={
        // Edit (admin): opens the godown's popup, which also holds Make main and Mark inactive / active
        isAdmin && (
          <button
            type="button"
            onClick={onEdit}
            className="flex min-h-9 items-center gap-1.5 rounded-control border border-current/50 px-3 text-sm font-medium hover:border-current"
          >
            <Pencil className="size-4" aria-hidden /> {t("edit")}
          </button>
        )
      }
      empty={shown.length === 0 ? t("emptyGodown") : undefined}
    >
      {shown.map((group) => (
        <GodownProductCard key={group.key} group={group} canMove onMove={onMove} />
      ))}
    </GodownShell>
  );
}
