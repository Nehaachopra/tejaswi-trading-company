"use client";

import { CartProductCards } from "../shared/cart-product-cards";
import { usePurchaseEntry } from "./state";

// the purchase's cart as the products stage shows its products, as a sale's (the shared cards): its rate before GST as
// Rate, and how many
export function PurchaseCartCards() {
  const { lines, figures, packOf, setCardFor, removeLine, kept } = usePurchaseEntry();
  return (
    <CartProductCards
      rows={lines.flatMap((l, i) => {
        const found = packOf(l.productId);
        return found
          ? [
              {
                rowId: l.productId,
                group: found.group,
                pack: found.pack,
                rate: figures[i]!.rate / 100,
                quantity: Number(l.quantity) || 0,
              },
            ]
          : [];
      })}
      onOpen={setCardFor}
      onRemove={removeLine}
      kept={kept}
    />
  );
}
