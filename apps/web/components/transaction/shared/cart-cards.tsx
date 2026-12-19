"use client";

import { Lock, Pencil, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { packLabel, rupees, titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";
import { ICON_BUTTON } from "~/components/ui/page-styles";

import {
  type Pack,
  type ProductGroup,
  ProductImage,
  productTitle,
} from "../../product/products/product-tile";
import { type CartRow } from "./cart-table";
import { SlotNumber } from "./slot-number";

// the cards in rows of two (three wider), scrolled up and down inside (room at the sides for their edges)
const GRID =
  "-mx-1 grid min-h-0 flex-1 grid-cols-2 content-start gap-2 overflow-y-auto overscroll-contain px-1 py-0.5 [scrollbar-width:thin] sm:grid-cols-3 sm:gap-3";

// what's in the cart as cards, scrolled up and down: each card its pack chip on top, the name and category |
// sub-category, the photo, then the price (Rate on a purchase) and Quantity, a row each, and under them the red bin and
// the pen; a tap on a card opens its product card to change it. Under them, the Total row: Items (how many) and Total (the
// cart's total) side by side, which stays put
export function CartCards({
  lines,
  packOf,
  priceLabel,
  itemsTotal,
  onOpen,
  onRemove,
  showTotal = true,
  detailRows,
  canRemove,
  lockedReason,
  twoPerRow = false,
  fourPerRow = false,
}: {
  lines: CartRow[];
  packOf: (id: string) => { group: ProductGroup; pack: Pack } | null;
  priceLabel: string;
  itemsTotal: number;
  onOpen: (productId: string) => void;
  onRemove: (productId: string) => void;
  // the Total row under the cards (left out where it already shows above them)
  showTotal?: boolean;
  // the rows under the photo in place of the price and quantity (a sale return's: Sold, Can return, Returning)
  detailRows?: (line: CartRow) => { key: string; label: string; value: ReactNode }[];
  // whether a card has the bin (a sale return's: only once something of it is coming back)
  canRemove?: (productId: string) => boolean;
  // why a card can't be changed (an edit's item refunded, or its replacement pending): a lock in place of the pen; a
  // tap shows the reason under the card, a hover too
  lockedReason?: (productId: string) => string | null;
  // two to a row at every width (the sale's Cart card, where the cart has half the card)
  twoPerRow?: boolean;
  // four to a row on a wider screen, each as wide as a sale's (a cart across the whole card: goods drawn)
  fourPerRow?: boolean;
}) {
  const t = useTranslations("transactions.sale");
  // the locked card whose reason is showing
  const [saidFor, setSaidFor] = useState<string | null>(null);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <ul className={cn(GRID, twoPerRow && "sm:grid-cols-2", fourPerRow && "sm:grid-cols-4")}>
        {lines.map((line) => {
          const found = packOf(line.productId);
          if (!found) return null;
          const { group, pack } = found;
          const label = `${productTitle(group)} ${packLabel(pack.packSize, pack.packSizeCode, pack.packCount)}`;
          const reason = lockedReason?.(line.productId) ?? null;
          // a locked card says why instead of opening
          const open = () => (reason ? setSaidFor((s) => (s === line.productId ? null : line.productId)) : onOpen(line.productId));
          return (
            <li
              key={line.productId}
              onClick={open}
              title={reason ?? undefined}
              className="row-arrive flex min-w-0 cursor-pointer flex-col gap-2 rounded-control border border-chestnut/15 p-2.5 hover:bg-chestnut/[0.03] sm:p-3.5"
            >
              {/* the pack chip (the card's button, for the keyboard) */}
              <div className="flex items-center">
                <button
                  type="button"
                  aria-haspopup={reason ? undefined : "dialog"}
                  aria-label={reason ? `${label}: ${reason}` : `${t("change")}: ${label}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    open();
                  }}
                  className="inline-flex min-h-7 shrink-0 items-center rounded-control bg-chestnut px-2.5 text-xs font-semibold text-ivory"
                >
                  {packLabel(pack.packSize, pack.packSizeCode, pack.packCount)}
                </button>
              </div>

              {/* the name, then category | sub-category */}
              <div className="min-w-0">
                <p
                  className="truncate font-heading text-base font-bold leading-6"
                  title={productTitle(group)}
                >
                  {productTitle(group)}
                </p>
                <p className="truncate text-xs opacity-70">
                  {titleCase(group.categoryName)} | {titleCase(group.subCategoryName)}
                </p>
              </div>
              {/* the photo as tall as the product tiles' (shorter on a phone) */}
              <ProductImage group={group} imageUrl={pack.imageUrl} className="w-full max-sm:h-24 max-sm:grid-rows-[100%] max-sm:aspect-auto!" />

              {/* the price and how many, a row each under a line: name left, figure right */}
              <div className="tabular mt-auto flex flex-col gap-1 border-t border-chestnut/15 pt-2">
                {(
                  detailRows?.(line) ?? [
                    { key: "price", label: priceLabel, value: rupees(line.price) },
                    { key: "quantity", label: t("quantity"), value: line.quantity.toLocaleString("en-IN") },
                  ]
                ).map((r) => (
                  <p key={r.key} className="flex items-baseline justify-between gap-2 text-xs">
                    <span>{r.label}</span>
                    <b className="truncate text-sm font-bold">{r.value}</b>
                  </p>
                ))}
              </div>
              {/* under a line, on the right: the bin (where it can come out), then the pen (change it), or a lock */}
              <div className="flex items-center justify-end gap-1 border-t border-chestnut/15">
                {(canRemove?.(line.productId) ?? true) && (
                  <button
                    type="button"
                    aria-label={`${t("remove")}: ${label}`}
                    title={t("remove")}
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemove(line.productId);
                    }}
                    className={`${ICON_BUTTON} size-10 text-danger`}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </button>
                )}
                {reason ? (
                  <span className="grid size-10 shrink-0 place-items-center text-chestnut/60" aria-hidden>
                    <Lock className="size-4" />
                  </span>
                ) : (
                  <button
                    type="button"
                    aria-label={`${t("change")}: ${label}`}
                    title={t("change")}
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpen(line.productId);
                    }}
                    className={`${ICON_BUTTON} size-10`}
                  >
                    <Pencil className="size-4" aria-hidden />
                  </button>
                )}
              </div>
              {/* a locked card tapped: why */}
              {reason && saidFor === line.productId && (
                <p role="status" className="text-xs font-semibold text-danger">
                  {reason}
                </p>
              )}
            </li>
          );
        })}
      </ul>

      {showTotal && <CartTotalRow count={lines.length} itemsTotal={itemsTotal} />}
    </div>
  );
}

// the Total row: Items with how many (only as wide as it needs), and Total with the cart's total, side by side; under
// the cart cards, and above a purchase's Products heading
// `hold`: a line card is open over it, so the count rolls only once that's closed
// `countOnly`: Items alone (the sale's Cart card, whose total shows beside it); `plain`: no chestnut, chestnut words on
// the card, the total right after its name as Items' count is (the sale's Products card, inside its Cart button)
export function CartTotalRow({
  count,
  itemsTotal,
  hold = false,
}: {
  count: number;
  itemsTotal: number;
  hold?: boolean;
  countOnly?: boolean;
  plain?: boolean;
  className?: string;
}) {
  const t = useTranslations("transactions.sale");
  return (
    <div className="flex gap-2 items-center">
      <p className="flex items-baseline gap-3 px-2.5 py-2.5">
        <span className="text-sm">{t("items")}</span>
        {/* the count rolls like a slot machine when an item goes in or out */}
        <SlotNumber value={count} hold={hold} className="font-heading text-lg font-extrabold" />
      </p>
        <p className="hidden sm:flex min-w-0 items-baseline px-2.5 py-2.5 gap-3">
          <span className="text-sm">{t("lineTotal")}</span>
          <span className="truncate whitespace-nowrap font-heading text-lg font-extrabold">{rupees(itemsTotal)}</span>
        </p>
    </div>
  );
}

