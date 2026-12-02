"use client";

import { CartCards } from "../shared/cart-cards";
import { useDrawingEntry } from "./state";

// the drawing's cart, a row for each line: a pack's cost (before GST), quantity, and the cost with the GST reversed
function useCartRows() {
  const { lines, figures } = useDrawingEntry();
  return lines.map((l, i) => ({
    productId: l.productId,
    price: figures[i]!.unit / 100,
    quantity: Number(l.quantity) || 0,
    total: figures[i]!.total / 100,
  }));
}

// the cart's cards on the Cart stage, as a sale's: only how many under each photo (no cost row)
export function DrawingCartCards() {
  const { t, ts, packOf, goodsTotal, setCardFor, removeLine } = useDrawingEntry();
  return (
    <CartCards
      lines={useCartRows()}
      packOf={packOf}
      priceLabel={t("cost")}
      itemsTotal={goodsTotal}
      onOpen={setCardFor}
      onRemove={removeLine}
      detailRows={(line) => [{ key: "quantity", label: ts("quantity"), value: line.quantity.toLocaleString("en-IN") }]}
      showTotal={false}
      // across the whole card: four to a row, each a sale's width
      fourPerRow
    />
  );
}
