"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { parseAmount } from "~/lib/price";

import { AnyBrandCard as SharedCard } from "../shared/product-lists/any-brand-card";
import { PackCount } from "../shared/pack-count";
import { OrderBrandPopup } from "./order-brand-popup";
import { usePurchaseEntry } from "./state";

// an arrival's item of any brand, on the shared popup (as a dispatch's): each brand at its cost with GST; fewer than the
// order waits for, or all of it, never more. Add product, the last card in + Product's popup, adds one
// that isn't there yet, from the bill (made when the purchase is saved)
export function AnyBrandCard() {
  const {
    t,
    ts,
    heldNow,
    choosing,
    setChoosing,
    order,
    products,
    buyable,
    openLineOf,
    packOf,
    putChoices,
  } = usePurchaseEntry();
  const tp = useTranslations("products.items");
  const [adding, setAdding] = useState(false);
  const line = order?.lines.find((l) => l.id === choosing?.lineId);
  if (!choosing || !line) return null;
  const close = () => setChoosing(null);
  const left = Math.max(0, line.quantity - line.received);
  const quantity = choosing.lines.reduce((a, l) => a + (Number(l.quantity) || 0), 0);
  return (
    <>
      <SharedCard
        line={line}
        left={left}
        way="received"
        // the brands that fit, the one pack size of each
        brands={products.flatMap((g) =>
          g.packs
            .filter((p) => buyable(p) && openLineOf(p.productId)?.id === line.id)
            .map((p) => ({ ...g, packs: [p] })),
        )}
        chosen={choosing.lines.flatMap((l) => {
          const found = packOf(l.productId);
          if (!found) return [];
          return [
            {
              productId: l.productId,
              ...found,
              quantity: Number(l.quantity) || 0,
              price: parseAmount(l.priceGst) ?? 0,
            },
          ];
        })}
        saved={choosing.saved}
        canAdd={() => true}
        badge={(p) => (
          <PackCount n={heldNow(p.productId)} label={ts("quantity")} className="justify-center" />
        )}
        covered={adding || choosing.brandFor !== null}
        onOpenBrand={(productId) => setChoosing({ ...choosing, brandFor: productId })}
        onTakeOut={(productId) =>
          setChoosing({
            ...choosing,
            lines: choosing.lines.filter((l) => l.productId !== productId),
          })
        }
        onRemove={() => {
          putChoices(line.id, []);
          close();
        }}
        onDone={() => {
          putChoices(line.id, choosing.lines);
          close();
        }}
        onClose={close}
        limit={quantity > left ? t("orderCap", { n: left.toLocaleString("en-IN") }) : null}
        onAddProduct={() => setAdding(true)}
      />
      {adding && (
        <OrderBrandPopup
          item={line}
          title={tp("add")}
          onClose={() => setAdding(false)}
          onAdded={(productId) => {
            setAdding(false);
            setChoosing({ ...choosing, brandFor: productId });
          }}
        />
      )}
    </>
  );
}
