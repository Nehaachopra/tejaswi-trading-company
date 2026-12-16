"use client";

import { CartButton } from "../shared/cart-button";
import { useSaleEntry } from "./state";

// the sale's cart, a row for each line: a pack's rate before GST (as a purchase's), quantity and total
function useCartRows() {
  const { cartRows, packOf, productOf } = useSaleEntry();
  return cartRows.flatMap((r) =>
    packOf(productOf(r.id))
      ? [
          {
            productId: r.id,
            price: r.rate / 100,
            quantity: Number(r.quantity) || 0,
            total: r.total / 100,
          },
        ]
      : [],
  );
}

// the sale's cart button: only the icon, the count and a ›; a tap slides the Products card to the cart
export function SaleCartButton({ onSlide }: { onSlide: () => void }) {
  const { t, packOf, productOf, itemsTotal, setCardFor, removeLine, cardFor, choosing } =
    useSaleEntry();
  return (
    <CartButton
      rows={useCartRows()}
      packOf={(id) => packOf(productOf(id))}
      priceLabel={t("rate")}
      itemsTotal={itemsTotal}
      onOpen={setCardFor}
      onRemove={removeLine}
      lineOpen={cardFor !== null || choosing !== null}
      iconOnly
      filled
      onSlide={onSlide}
    />
  );
}
