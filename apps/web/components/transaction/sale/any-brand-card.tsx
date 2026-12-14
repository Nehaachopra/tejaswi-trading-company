"use client";

import { rupees } from "~/lib/format";

import { AnyBrandCard as SharedCard } from "../shared/product-lists/any-brand-card";
import { priceOf, useSaleEntry } from "./state";

// a dispatch's item of any brand, on the shared popup: each brand at the price it sells at, as much as there is in
// stock; fewer than the order needs, all of it, or more (asked about at Cart)
export function AnyBrandCard() {
  const {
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
  const line = order?.lines.find((l) => l.id === choosing?.lineId);
  if (!choosing || !line) return null;
  const close = () => setChoosing(null);
  return (
    <SharedCard
      line={line}
      left={itemLeft(line)}
      way="out"
      // the brands that fit, the one pack size of each (one the order also waits for by name too)
      brands={products.flatMap((g) =>
        g.packs
          .filter((p) => p.gstPercent != null && anyLineOf(p.productId)?.id === line.id)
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
            price: priceOf(l, found.pack),
          },
        ];
      })}
      saved={choosing.saved}
      canAdd={(p) => freeForAny(p) > 0}
      badge={(p) => (
        <span className="font-heading text-xl font-semibold">
          {p.priceAfterGst != null ? rupees(p.priceAfterGst) : "–"}
        </span>
      )}
      covered={choosing.brandFor !== null}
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
    />
  );
}
