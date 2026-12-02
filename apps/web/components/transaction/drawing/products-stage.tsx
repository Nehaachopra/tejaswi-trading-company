"use client";

import { ProductsStage as SharedStage } from "../shared/products-stage";
import { LineCard } from "./line-card";
import { useDrawingEntry } from "./state";

// goods drawn: the products stage, as a sale's, on the shared one: the filters, then every pack size that can be taken
// (free stock, a cost and a GST %), each tile with how many packs are free under its photo; Add opens the line card.
// In Next's place the Items | Total and Cart button, on to the cart
export function ProductsStage() {
  const { ts, products, categories, lines, goodsTotal, setCardFor, takeable, freeOf, next } = useDrawingEntry();
  return (
    <SharedStage
      products={products}
      categories={categories}
      canList={takeable}
      taken={new Set(lines.map((l) => l.productId))}
      onAdd={setCardFor}
      // how many packs are free ("12 packs", the word small and muted)
      badge={(p) => (
        <span className="flex items-baseline gap-1">
          <span className="font-heading text-xl font-semibold">{freeOf(p).toLocaleString("en-IN")}</span>
          <span className="text-xs opacity-70">{ts("packsWord", { n: freeOf(p) })}</span>
        </span>
      )}
      count={lines.length}
      itemsTotal={goodsTotal}
      onNext={() => void next()}
      noProducts={ts("noProducts")}
      allTaken={ts("allInCart")}
    >
      <LineCard />
    </SharedStage>
  );
}
