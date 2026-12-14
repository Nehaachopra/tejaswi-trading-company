"use client";

import { BrowseStage } from "./browse-stage";
import { OrderStage } from "./order-stage";
import { ProductDetailsCard } from "./product-details-card";
import { usePurchaseEntry } from "./state";

// a purchase's products stage, as a sale's: the products in one list (BrowseStage). An arrival on a purchase order: the
// order's items (OrderStage), and from Add other products the rest as its own stage (BrowseStage; its Back is the
// card's, see form)
export function ProductsStage() {
  const { order, othersOpen } = usePurchaseEntry();
  return (
    <>
      {order && !othersOpen ? <OrderStage /> : <BrowseStage />}
      <ProductDetailsCard />
    </>
  );
}
