"use client";

import { ArrowRightLeft, ChevronDown, Pencil } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { packLabel, titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";
import type { RouterOutputs } from "@repo/trpc/client";

import { PackChips } from "../../product/products/pack-chips";
import { ProductImage, productTitle } from "../../product/products/product-tile";

type GodownStock = RouterOutputs["inventory"]["stock"]["byGodown"][number];
type GodownProduct = GodownStock["products"][number];

// one product inside a godown: its pack sizes on top (scrolling sideways when they overflow); then the image, the name
// and category | sub-category, and the picked pack size's quantity with that pack size under it, in one row; Move for
// the picked pack size last
function GodownProductCard({ group, canMove, onMove }: { group: GodownProduct; canMove: boolean; onMove: (productId: string) => void }) {
  const t = useTranslations("stock.godowns");
  const [selected, setSelected] = useState(group.packs[0]!.productId);
  const pack = group.packs.find((p) => p.productId === selected) ?? group.packs[0]!;

  return (
    <li className="flex min-w-0 flex-col gap-2.5 rounded-control border border-chestnut/20 p-2.5">
      {/* pack sizes */}
      <PackChips packs={group.packs.map((p) => ({ ...p, isActive: true }))} selected={pack.productId} onSelect={setSelected} label={t("packSizes")} />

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
        <p className="col-start-3 row-start-1 flex flex-col items-end">
          <span className="tabular font-heading text-2xl font-bold leading-8">{pack.quantity.toLocaleString("en-IN")}</span>
          <span className="tabular text-xs text-chestnut/70">{packLabel(pack.packSize, pack.packSizeCode, pack.packCount)}</span>
        </p>
      </div>

      {/* Move for the picked pack size, across the card */}
      {canMove && (
        <button
          type="button"
          onClick={() => onMove(pack.productId)}
          className="flex min-h-10 w-full items-center justify-center gap-1.5 rounded-control border border-chestnut/50 px-2.5 text-sm font-medium hover:border-chestnut"
        >
          <ArrowRightLeft className="size-4" aria-hidden /> {t("moveThis")}
        </button>
      )}
    </li>
  );
}

// a tag beside the godown's name (Main, Office, Being counted, Inactive)
const tag = "shrink-0 rounded-control border border-current px-2 py-0.5 text-xs font-semibold";

// one godown: a header (name and tags with the arrow, how many items and how much in all with the admin's Edit) that opens and closes
// the products it holds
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
  const [open, setOpen] = useState(true);
  // every pack size's quantity in it, added up
  const quantity = godown.products.reduce((sum, p) => sum + p.packs.reduce((q, k) => q + k.quantity, 0), 0);
  const bodyId = `godown-${godown.godownId}`;

  return (
    <section
      className={cn(
        // (clip, not hidden: the header stays stuck to the page while its products scroll by)
        "overflow-clip rounded-control border",
        isActive ? "on-ivory border-ivory bg-ivory text-chestnut" : "border-dashed border-ivory/60 text-ivory",
      )}
    >
      {/* the header in two rows: the name and its tags with the arrow on the right, then how many items and how much in
          all with Edit on the right; tap the name or the stats to open or close. It stays under the filters (the header's
          4rem and the filters' 3.25rem, as History's months) until its last product has scrolled past */}
      <header
        className={cn(
          "sticky top-[7.25rem] z-10 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 rounded-t-control py-3 pl-4 pr-3",
          isActive ? "bg-ivory" : "bg-chestnut",
        )}
      >
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen((v) => !v)}
          disabled={!isActive}
          className="row-span-2 grid grid-rows-subgrid items-center text-left"
        >
          <span className="flex flex-wrap items-center gap-2">
            <h2 className="min-w-0 truncate font-heading text-xl font-bold leading-7">{godown.godownName}</h2>
            {/* the main godown: returned items go into it */}
            {godown.isMain && <span className={tag}>{t("main")}</span>}
            {/* an office says so; a godown needs no tag */}
            {godown.type === "office" && <span className={tag}>{t("office")}</span>}
            {godown.beingCounted && <span className={tag}>{t("beingCounted")}</span>}
            {!isActive && <span className={tag}>{t("inactive")}</span>}
          </span>
          <span className="flex gap-4 text-sm">
            <span>
              <b className="tabular">{godown.productCount.toLocaleString("en-IN")}</b> {t("items", { count: godown.productCount })}
            </span>
            <span>
              <b className="tabular">{quantity.toLocaleString("en-IN")}</b> {t("quantity")}
            </span>
          </span>
        </button>

        {/* the arrow, in line with the name */}
        {isActive && (
          <button
            type="button"
            tabIndex={-1}
            aria-hidden
            onClick={() => setOpen((v) => !v)}
            className="col-start-2 row-start-1 grid size-9 place-items-center justify-self-end"
          >
            <ChevronDown className={cn("size-5 transition-transform", open && "rotate-180")} />
          </button>
        )}

        {/* Edit (admin), in line with the stats: opens the godown's popup, which also holds Make main and Mark inactive /
            active */}
        {isAdmin && (
          <button
            type="button"
            onClick={onEdit}
            className="col-start-2 row-start-2 flex min-h-9 items-center gap-1.5 justify-self-end rounded-control border border-current/50 px-3 text-sm font-medium hover:border-current"
          >
            <Pencil className="size-4" aria-hidden /> {t("edit")}
          </button>
        )}
      </header>

      {/* the products it holds */}
      {isActive && open && (
        <div id={bodyId} className="border-t border-chestnut/15 p-3">
          {shown.length === 0 ? (
            <p className="py-4 text-center text-sm text-chestnut/70">{t("emptyGodown")}</p>
          ) : (
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {shown.map((group) => (
                <GodownProductCard key={group.key} group={group} canMove={!godown.beingCounted} onMove={onMove} />
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
