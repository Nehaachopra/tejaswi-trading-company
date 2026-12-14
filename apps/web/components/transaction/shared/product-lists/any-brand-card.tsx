"use client";

import { Pencil, Plus, Trash2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { FieldMessage } from "~/components/ui/field-message";
import { ADD_ON_IVORY, ICON_BUTTON } from "~/components/ui/page-styles";
import { packLabel, rupees, titleCase } from "~/lib/format";
import { useScrollLock } from "~/lib/use-scroll-lock";
import { cn } from "~/lib/utils";

import {
  type Pack,
  type ProductGroup,
  ProductImage,
  productTitle,
} from "../../../product/products/product-tile";
import { AddTile } from "../add-tile";
import { PackBar } from "../pack-bar";
import { PACK_TAG } from "../product-details-card";
import { Tile } from "../products-stage";

// the chosen brands' columns: Brand, Quantity, and Actions (the pen and the bin)
const columns = "grid grid-cols-[minmax(0,1fr)_4rem_5rem] items-center gap-2";

const SCRIM = "fixed inset-0 z-50 overflow-y-auto bg-[rgba(30,12,6,0.62)] backdrop-blur-[3px]";
const CARD =
  "on-ivory flex w-[min(360px,100%)] min-w-0 animate-zoom-in flex-col gap-3 rounded-control bg-ivory p-4 text-chestnut shadow-[0_12px_40px_rgba(0,0,0,0.4)]";

// an order's item of any brand (a sale's dispatch, a purchase's arrival): the pack size and its category | sub-category,
// the bar with how many the order still needs, the brands added (each with a pen and a bin), and + Product, which opens
// the other brands' cards (as on the products stage) in a popup over this one. How many go is what the brands added come
// to. This card stays where it is all along: a brand's own card opens over it (`covered`), and Add there only
// fills in the list here. Add to cart puts every brand added in the cart. The ✕ leaves without changing the cart (a tap
// outside or Escape too, while no brand's been added)
export function AnyBrandCard({
  line,
  left: orderedLeft,
  way,
  brands,
  chosen,
  saved,
  canAdd,
  badge,
  covered,
  onOpenBrand,
  onTakeOut,
  onRemove,
  onDone,
  onClose,
  limit = null,
  onAddProduct,
}: {
  // the order's item
  line: Pick<Pack, "packSize" | "packSizeCode" | "packCount"> & {
    category: string;
    subCategory: string;
  };
  // how many of it the order still waits for
  left: number;
  // going out (a sale) or coming in (a purchase)
  way: "out" | "received";
  // the brands that fit, each with only that pack size, chosen or not
  brands: ProductGroup[];
  // those added: the product, how many, and the price (or cost) of one with GST
  chosen: {
    productId: string;
    group: ProductGroup;
    pack: Pack;
    quantity: number;
    price: number;
  }[];
  // in the cart already: Save in place of Add to cart, and a bin that takes it all out
  saved: boolean;
  canAdd: (pack: Pack) => boolean;
  badge?: (pack: Pack) => ReactNode;
  // a card is open over this one: Escape is that one's
  covered: boolean;
  onOpenBrand: (productId: string) => void;
  onTakeOut: (productId: string) => void;
  onRemove: () => void;
  onDone: () => void;
  onClose: () => void;
  // why what's added can't go in the cart (a purchase: more than was ordered); a sale asks at Cart instead
  limit?: string | null;
  // + Product's popup ends in Add product, for one that isn't a product yet (a purchase's, from the bill)
  onAddProduct?: () => void;
}) {
  const t = useTranslations("transactions.sale");
  const to = useTranslations("orders");
  const tp = useTranslations("products.items");
  const [tried, setTried] = useState(false);
  // + Product tapped: the other brands' cards show over this one. Its ✕, a tap outside or Escape comes back here
  const [picking, setPicking] = useState(false);
  const typed = chosen.length > 0;

  useScrollLock();
  // Escape closes the top one
  useEffect(() => {
    if (covered) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (picking) setPicking(false);
      else if (!typed) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [covered, typed, picking, onClose]);

  const quantity = chosen.reduce((a, l) => a + l.quantity, 0);
  const left = orderedLeft - quantity;
  // the brands not chosen yet, those that can't be added (no stock) last
  const others = brands.filter((g) => !chosen.some((l) => l.productId === g.packs[0]!.productId));
  const addable = (g: ProductGroup) => canAdd(g.packs[0]!);
  const size = packLabel(line.packSize, line.packSizeCode, line.packCount);
  const under = `${titleCase(line.category)} | ${titleCase(line.subCategory)}`;
  const error = !tried ? null : quantity < 1 ? t("anyBrand.addOne") : limit;
  const done = () => (quantity < 1 || limit ? setTried(true) : onDone());

  return createPortal(
    <>
      <div inert={covered || picking} className={cn(SCRIM, "animate-fade-in")}>
        <div
          onClick={(e) => e.target === e.currentTarget && !typed && onClose()}
          className="flex min-h-full items-center justify-center p-4"
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label={`${t("anyBrand.name")}: ${under} ${size}`}
            className={CARD}
          >
            {/* the pack size; on the right, for one in the cart a bin (all its brands), then ✕; under them the category |
                sub-category */}
            <div className="flex items-center justify-between">
              <span className={PACK_TAG}>{size}</span>
              <span className="flex items-center">
                {saved && (
                  <button
                    type="button"
                    onClick={onRemove}
                    aria-label={t("removeFromCart")}
                    title={t("removeFromCart")}
                    className={`${ICON_BUTTON} p-2 text-danger`}
                  >
                    <Trash2 className="size-5" aria-hidden />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={t("close")}
                  className={`${ICON_BUTTON} p-2`}
                >
                  <X className="size-5" aria-hidden />
                </button>
              </span>
            </div>
            <p className="text-sm font-semibold">{under}</p>

            <PackBar total={orderedLeft} added={quantity} way={way} totalLabel={t("ordered")} />

            {/* the brands chosen, in columns as the godowns are: the brand and how many go, then its pen and
                bin; none yet: the same headings, and "No brand added" under them */}
            <ul className="flex flex-col border-b border-chestnut/15">
              <li className={cn(columns, "border-b border-chestnut/15 pb-1 text-xs font-semibold")}>
                <span className="opacity-60">{t("brand")}</span>
                <span className="text-center opacity-60">{t("quantity")}</span>
                <span className="text-center opacity-60">{t("anyBrand.actions")}</span>
              </li>
              {chosen.length === 0 && (
                <li className="py-3 text-center text-sm opacity-70">{t("anyBrand.none")}</li>
              )}
              {chosen.map((l) => {
                const name = productTitle(l.group);
                return (
                  <li
                    key={l.productId}
                    className={cn(columns, "py-2 text-sm [&+&]:border-t [&+&]:border-chestnut/15")}
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <ProductImage
                        group={l.group}
                        imageUrl={l.pack.imageUrl}
                        className="size-11 shrink-0 [&_span]:text-base"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-2 font-semibold [overflow-wrap:anywhere]">
                          {name}
                        </span>
                        <span className="tabular block text-xs opacity-70">{rupees(l.price)}</span>
                      </span>
                    </span>
                    <b className="tabular text-center">{l.quantity.toLocaleString("en-IN")}</b>
                    <span className="flex shrink-0 items-center">
                      <button
                        type="button"
                        onClick={() => onOpenBrand(l.productId)}
                        aria-label={`${t("change")}: ${name}`}
                        title={t("change")}
                        className={`${ICON_BUTTON} size-10`}
                      >
                        <Pencil className="size-4" aria-hidden />
                      </button>
                      <button
                        type="button"
                        onClick={() => onTakeOut(l.productId)}
                        aria-label={`${t("remove")}: ${name}`}
                        title={t("remove")}
                        className={`${ICON_BUTTON} size-10 text-danger`}
                      >
                        <Trash2 className="size-4" aria-hidden />
                      </button>
                    </span>
                  </li>
                );
              })}
            </ul>

            {/* + Product, while the order still needs some: opens the other brands' cards */}
            {left > 0 && (others.length > 0 || onAddProduct) && (
              <button
                type="button"
                onClick={() => setPicking(true)}
                aria-haspopup="dialog"
                className={cn(ADD_ON_IVORY, "sm:w-full")}
              >
                <Plus className="size-4" aria-hidden /> {to("rows.add")}
              </button>
            )}

            {/* Add to cart (or Save), always tappable; under it what's missing, once tapped */}
            <div className="mt-1 flex flex-col gap-2">
              <button
                type="button"
                data-recheck
                onClick={done}
                className="flex min-h-12 w-full items-center justify-center rounded-control bg-chestnut font-heading text-lg font-bold text-ivory"
              >
                {t(saved ? "saveLine" : "addToCart")}
              </button>
              {error && (
                <FieldMessage key={error} className="mt-0">
                  {error}
                </FieldMessage>
              )}
            </div>
          </section>
        </div>
      </div>

      {/* + Product's popup card, over this one: the pack size and ✕, the category | sub-category, then the other brands'
          cards (a purchase's last one adds a product); Add opens that brand's own card in its place */}
      {picking && (
        <div className={cn(SCRIM, "animate-fade-in")}>
          <div
            onClick={(e) => e.target === e.currentTarget && setPicking(false)}
            className="flex min-h-full items-center justify-center p-4"
          >
            <section
              role="dialog"
              aria-modal="true"
              aria-label={`${to("rows.add")}: ${under} ${size}`}
              className={CARD}
            >
              <div className="flex items-center justify-between">
                <span className={PACK_TAG}>{size}</span>
                <button
                  type="button"
                  autoFocus
                  onClick={() => setPicking(false)}
                  aria-label={t("close")}
                  className={`${ICON_BUTTON} p-2`}
                >
                  <X className="size-5" aria-hidden />
                </button>
              </div>
              <p className="text-sm font-semibold">{under}</p>
              <ul className="grid grid-cols-2 gap-2">
                {[...others.filter(addable), ...others.filter((g) => !addable(g))].map((g) => (
                  <Tile
                    key={g.packs[0]!.productId}
                    group={g}
                    badge={badge}
                    canAdd={canAdd}
                    onAdd={(productId) => {
                      setPicking(false);
                      onOpenBrand(productId);
                    }}
                    phoneShort={false}
                  />
                ))}
                {onAddProduct && (
                  <AddTile
                    label={tp("add")}
                    onClick={() => {
                      setPicking(false);
                      onAddProduct();
                    }}
                  />
                )}
              </ul>
            </section>
          </div>
        </div>
      )}
    </>,
    document.body,
  );
}
