"use client";

import { CartProductCards } from "../shared/cart-product-cards";
import { useSaleEntry } from "./state";

// the sale's cart as the products stage shows its products (the shared cards)
export function SaleCartCards() {
  const { cartRows, packOf, productOf, setCardFor, removeLine, kept } = useSaleEntry();
  return (
    <CartProductCards
      rows={cartRows.flatMap((r) => {
        const found = packOf(productOf(r.id));
        return found
          ? [
              {
                rowId: r.id,
                group: found.group,
                pack: found.pack,
                rate: r.rate / 100,
                quantity: Number(r.quantity) || 0,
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
