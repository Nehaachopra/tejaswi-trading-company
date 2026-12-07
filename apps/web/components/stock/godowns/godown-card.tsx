"use client";

import { ArrowRightLeft, Pencil } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { RouterOutputs } from "@repo/trpc/client";

import { GODOWN_TAG, GodownShell } from "./godown-shell";
import { type GodownProduct, ProductFace } from "./product-face";

type GodownStock = RouterOutputs["inventory"]["stock"]["byGodown"][number];

// one product inside a godown: its face (pack sizes, then the image, name and quantity) with Move for the picked pack
// size right of the pack sizes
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
  const pack = group.packs.find((p) => p.productId === selected) ?? group.packs[0]!;

  return (
    <li className="flex min-w-0 flex-col gap-2.5 rounded-control border border-chestnut/20 p-2.5">
      <ProductFace
        group={group}
        packs={group.packs}
        pack={pack}
        onSelect={setSelected}
        action={
          // Move for the picked pack size, right of the pack sizes
          canMove && (
            <button
              type="button"
              onClick={() => onMove(pack.productId)}
              className="flex min-h-8 shrink-0 items-center gap-1.5 rounded-control border border-chestnut/50 px-2.5 text-sm font-medium hover:border-chestnut"
            >
              <ArrowRightLeft className="size-4" aria-hidden /> {t("moveThis")}
            </button>
          )
        }
      />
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
