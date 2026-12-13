"use client";

import { rupees } from "~/lib/format";
import { parseAmount } from "~/lib/price";

import type { Pack } from "../../product/products/product-tile";
import { BrowseStage } from "./browse-stage";
import { OrderStage } from "./order-stage";
import { ProductDetailsCard } from "./product-details-card";
import { useSaleEntry } from "./state";

// a sale's products stage: the category first, then its products (BrowseStage). A dispatch on a sale order: the order's
// items (OrderStage), and from Add other products the same browsing as its own stage (its Back is the card's, see form)
export function ProductsStage() {
  const { order, orderPrice, othersOpen } = useSaleEntry();
  // a card's price with GST: the order's for what it waits for, else the saved one (– with none)
  const badge = (p: Pack) => {
    const price = parseAmount(orderPrice(p)) ?? p.priceAfterGst;
    return (
      <span className="font-heading text-xl font-bold">
        {price != null ? rupees(price) : "–"}
      </span>
    );
  };
  return (
    <>
      {order && !othersOpen ? <OrderStage badge={badge} /> : <BrowseStage badge={badge} />}
      <ProductDetailsCard />
    </>
  );
}
