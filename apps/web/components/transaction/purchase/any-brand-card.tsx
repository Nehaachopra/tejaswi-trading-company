"use client";

import { Plus } from "lucide-react";
import { useState } from "react";

import { ADD_ON_IVORY } from "~/components/ui/page-styles";
import { parseAmount } from "~/lib/price";
import { cn } from "~/lib/utils";

import { AnyBrandCard as SharedCard } from "../shared/product-lists/any-brand-card";
import { PackCount } from "../shared/pack-count";
import { OrderBrandPopup } from "./order-brand-popup";
import { usePurchaseEntry } from "./state";

// an arrival's item of any brand, on the shared popup (as a dispatch's): each brand at its cost with GST; fewer than the
// order waits for, or all of it, never more. + Brand adds one that isn't a product yet, from the bill
export function AnyBrandCard() {
  const { t, ts, heldNow, choosing, setChoosing, order, products, buyable, openLineOf, packOf, putChoices } = usePurchaseEntry();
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
          g.packs.filter((p) => buyable(p) && openLineOf(p.productId)?.id === line.id).map((p) => ({ ...g, packs: [p] })),
        )}
        chosen={choosing.lines.flatMap((l) => {
          const found = packOf(l.productId);
          if (!found) return [];
          return [{ productId: l.productId, ...found, quantity: Number(l.quantity) || 0, price: parseAmount(l.priceGst) ?? 0 }];
        })}
        saved={choosing.saved}
        canAdd={() => true}
        badge={(p) => <PackCount n={heldNow(p.productId)} label={ts("quantity")} />}
        covered={adding || choosing.brandFor !== null}
        onOpenBrand={(productId) => setChoosing({ ...choosing, brandFor: productId })}
        onTakeOut={(productId) => setChoosing({ ...choosing, lines: choosing.lines.filter((l) => l.productId !== productId) })}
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
        extraButton={
          <button
            type="button"
            onClick={() => setAdding(true)}
            aria-haspopup="dialog"
            className={cn(ADD_ON_IVORY, "sm:w-full")}
          >
            <Plus className="size-4" aria-hidden /> {ts("brand")}
          </button>
        }
      />
      {adding && (
        <OrderBrandPopup
          item={line}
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
