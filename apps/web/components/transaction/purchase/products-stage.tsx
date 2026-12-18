"use client";

import { BillStage } from "./bill-stage";
import { BrowseStage } from "./browse-stage";
import { OrderStage } from "./order-stage";
import { ProductDetailsCard } from "./product-details-card";
import { usePurchaseEntry } from "./state";

// a purchase's products stage, as a sale's: the products in one list (BrowseStage). An arrival on a purchase order: the
// order's items (OrderStage), and from Add other products the rest as its own stage (BrowseStage; its Back is the
// card's, see form). A bill read by Auto fill: the bill's items (BillStage), other products under them
export function ProductsStage() {
  const { order, othersOpen, billQueue } = usePurchaseEntry();
  return (
    <>
      {order && !othersOpen ? <OrderStage /> : !order && billQueue.length > 0 ? <BillStage /> : <BrowseStage />}
      <ProductDetailsCard />
    </>
  );
}
