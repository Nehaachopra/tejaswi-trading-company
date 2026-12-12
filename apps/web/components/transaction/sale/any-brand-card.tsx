"use client";

import { Pencil, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { FieldMessage } from "~/components/ui/field-message";
import { ICON_BUTTON } from "~/components/ui/page-styles";
import { packLabel, rupees, titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";

import { ProductImage, productTitle } from "../../product/products/product-tile";
import { TILE_GRID } from "../shared/cart-button";
import { SackMeter } from "../shared/pack-parts";
import { PACK_TAG } from "../shared/product-details-card";
import { Tile } from "../shared/products-stage";
import { MoreAsk } from "./more-ask";
import { priceOf, useSaleEntry } from "./state";

// the chosen brands' columns: Brand, Quantity, then the pen and the bin
const columns = "grid grid-cols-[minmax(0,1fr)_4rem_5rem] items-center gap-2";

// an order's item of any brand: the pack size and its category | sub-category, the bar with how many the order still
// needs, the brands added (each with a pen and a bin), and the other brands' cards as any sale's. How many go is what the
// brands added come to. A brand's Add opens its own card in this one's place. Add to cart puts every brand added in the
// cart, fewer than the order needs or more (more is asked first, unless a brand's card asked it already). The ✕ leaves without changing the cart (a tap outside
// or Escape too, while no brand's been added)
export function AnyBrandCard() {
  const {
    t,
    choosing,
    setChoosing,
    order,
    products,
    anyLineOf,
    itemLeft,
    packOf,
    freeForAny,
    putChoices,
  } = useSaleEntry();
  const [tried, setTried] = useState(false);
  const [askMore, setAskMore] = useState(false);
  const close = () => setChoosing(null);
  const typed = !!choosing && choosing.lines.length > 0;

  // the page behind doesn't scroll, and Escape closes
  useEffect(() => {
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !typed && setChoosing(null);
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [typed, setChoosing]);

  const line = order?.lines.find((l) => l.id === choosing?.lineId);
  if (!choosing || !line) return null;

  // the brands that fit, the one pack size of each (one the order also waits for by name too)
  const brands = products.flatMap((g) =>
    g.packs
      .filter((p) => p.gstPercent != null && anyLineOf(p.productId)?.id === line.id)
      .map((p) => ({ ...g, packs: [p] })),
  );
  const orderedLeft = itemLeft(line);
  const quantity = choosing.lines.reduce((a, l) => a + (Number(l.quantity) || 0), 0);
  const left = orderedLeft - quantity;
  // the brands not chosen yet, those with no stock last
  const others = brands.filter(
    (g) => !choosing.lines.some((l) => l.productId === g.packs[0]!.productId),
  );
  const hasStock = (g: (typeof brands)[number]) => freeForAny(g.packs[0]!) > 0;
  const size = packLabel(line.packSize, line.packSizeCode, line.packCount);
  const under = `${titleCase(line.category)} | ${titleCase(line.subCategory)}`;
  const error = tried && quantity < 1 ? t("anyBrand.addOne") : null;

  const openBrand = (productId: string) => setChoosing({ ...choosing, brandFor: productId });
  const takeOut = (productId: string) =>
    setChoosing({ ...choosing, lines: choosing.lines.filter((l) => l.productId !== productId) });
  const lineId = line.id;
  const chosenLines = choosing.lines;
  function done(more = false) {
    if (quantity < 1) return setTried(true);
    if (quantity > orderedLeft && quantity !== choosing?.moreOk && !more) return setAskMore(true);
    putChoices(lineId, chosenLines);
    close();
  }

  return createPortal(
    <div className="fixed inset-0 z-50 animate-fade-in overflow-y-auto bg-[rgba(30,12,6,0.62)] backdrop-blur-[3px]">
      <div
        onClick={(e) => e.target === e.currentTarget && !typed && close()}
        className="flex min-h-full items-center justify-center p-4"
      >
        <section
          role="dialog"
          aria-modal="true"
          aria-label={`${t("anyBrand.name")}: ${under} ${size}`}
          className="on-ivory flex w-[min(600px,100%)] min-w-0 animate-zoom-in flex-col gap-3 rounded-control bg-ivory p-4 text-chestnut shadow-[0_12px_40px_rgba(0,0,0,0.4)]"
        >
          {/* the pack size; on the right, for one in the cart a bin (all its brands), then ✕; under them the category |
              sub-category */}
          <div className="flex items-center justify-between">
            <span className={PACK_TAG}>{size}</span>
            <span className="flex items-center">
              {choosing.saved && (
                <button
                  type="button"
                  onClick={() => {
                    putChoices(lineId, []);
                    close();
                  }}
                  aria-label={t("removeFromCart")}
                  title={t("removeFromCart")}
                  className={`${ICON_BUTTON} p-2 text-danger`}
                >
                  <Trash2 className="size-5" aria-hidden />
                </button>
              )}
              <button
                type="button"
                onClick={close}
                aria-label={t("close")}
                className={`${ICON_BUTTON} p-2`}
              >
                <X className="size-5" aria-hidden />
              </button>
            </span>
          </div>
          <p className="text-sm font-semibold">{under}</p>

          <SackMeter
            label={t("anyBrand.left")}
            left={left}
            share={orderedLeft > 0 ? (quantity / orderedLeft) * 100 : 0}
            // (more than the order needs: the bar is all that's added, the sack where the order ends)
            overAt={quantity > 0 ? (orderedLeft / quantity) * 100 : 0}
            done={left === 0}
          />

          {/* the brands chosen, in columns as the godowns are: the brand and how many go, then its pen and
                  bin */}
          {choosing.lines.length > 0 && (
            <ul className="flex flex-col border-b border-chestnut/15">
              <li className={cn(columns, "border-b border-chestnut/15 pb-1 text-xs font-semibold")}>
                <span className="opacity-60">{t("brand")}</span>
                <span className="text-center opacity-60">{t("quantity")}</span>
                <span />
              </li>
              {choosing.lines.map((l) => {
                const found = packOf(l.productId);
                if (!found) return null;
                const name = productTitle(found.group);
                return (
                  <li
                    key={l.productId}
                    className={cn(columns, "py-2 text-sm [&+&]:border-t [&+&]:border-chestnut/15")}
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <ProductImage
                        group={found.group}
                        imageUrl={found.pack.imageUrl}
                        className="size-11 shrink-0 [&_span]:text-base"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-2 font-semibold [overflow-wrap:anywhere]">
                          {name}
                        </span>
                        <span className="tabular block text-xs opacity-70">
                          {rupees(priceOf(l, found.pack))}
                        </span>
                      </span>
                    </span>
                    <b className="tabular text-center">
                      {(Number(l.quantity) || 0).toLocaleString("en-IN")}
                    </b>
                    <span className="flex shrink-0 items-center">
                      <button
                        type="button"
                        onClick={() => openBrand(l.productId)}
                        aria-label={`${t("change")}: ${name}`}
                        title={t("change")}
                        className={`${ICON_BUTTON} size-10`}
                      >
                        <Pencil className="size-4" aria-hidden />
                      </button>
                      <button
                        type="button"
                        onClick={() => takeOut(l.productId)}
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
          )}

          {/* the other brands */}
          {others.length > 0 && (
            <ul className={TILE_GRID}>
              {[...others.filter(hasStock), ...others.filter((g) => !hasStock(g))].map((g) => (
                <Tile
                  key={g.packs[0]!.productId}
                  group={g}
                  ordered={false}
                  orderLeft={() => 0}
                  badge={(p) => (
                    <span className="font-heading text-xl font-semibold">
                      {p.priceAfterGst != null ? rupees(p.priceAfterGst) : "–"}
                    </span>
                  )}
                  canAdd={(p) => freeForAny(p) > 0}
                  onAdd={openBrand}
                  phoneShort={false}
                />
              ))}
            </ul>
          )}

          {/* Add to cart (or Save), always tappable; under it what's missing, once tapped */}
          <div className="mt-1 flex flex-col gap-2">
            <button
              type="button"
              data-recheck
              onClick={() => done()}
              className="flex min-h-12 w-full items-center justify-center rounded-control bg-chestnut font-heading text-lg font-bold text-ivory"
            >
              {t(choosing.saved ? "saveLine" : "addToCart")}
            </button>
            {error && (
              <FieldMessage key={error} className="mt-0">
                {error}
              </FieldMessage>
            )}
          </div>
        </section>
      </div>
      <MoreAsk
        open={askMore}
        item={line}
        product={null}
        left={orderedLeft}
        quantity={quantity}
        onYes={() => {
          setAskMore(false);
          done(true);
        }}
        onNo={() => setAskMore(false)}
      />
    </div>,
    document.body,
  );
}
