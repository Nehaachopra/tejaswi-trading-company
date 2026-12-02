"use client";

import { CartStage as SharedStage } from "../shared/cart-stage";
import { DrawingCartCards } from "./cart-button";
import { LineCard } from "./line-card";
import { useDrawingEntry } from "./state";

// goods drawn: the cart stage, as a sale's, on the shared one, but only its cart (nothing to discount or charge): the
// cart's cards across the card, each a sale's size, a tap opening the line card to change one
export function CartStage() {
  const { lines, goodsTotal } = useDrawingEntry();
  return (
    <SharedStage
      idPrefix="drawing"
      cards={<DrawingCartCards />}
      count={lines.length}
      itemsTotal={goodsTotal}
      cartOnly
    >
      <LineCard />
    </SharedStage>
  );
}
