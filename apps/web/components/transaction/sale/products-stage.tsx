"use client";

import { ChevronLeft } from "lucide-react";

import { rupees } from "~/lib/format";
import { parseAmount } from "~/lib/price";

import type { Pack } from "../../product/products/product-tile";
import { BrowseStage } from "./browse-stage";
import { OrderStage } from "./order-stage";
import { ProductDetailsCard } from "./product-details-card";
import { useSaleEntry } from "./state";

// a sale's products stage: the category first, then its products (BrowseStage). A dispatch on a sale order: the order's
// items (OrderStage), and from Add other products the same browsing in their place, with ‹ back to the items
export function ProductsStage() {
  const { t, order, orderPrice, othersOpen, setOthersOpen } = useSaleEntry();
  // a card's price with GST: the order's for what it waits for, else the saved one (– with none)
  const badge = (p: Pack) => {
    const price = parseAmount(orderPrice(p)) ?? p.priceAfterGst;
    return (
      <span className="font-heading text-xl font-semibold">
        {price != null ? rupees(price) : "–"}
      </span>
    );
  };
  return (
    <>
      {order && !othersOpen ? (
        <OrderStage badge={badge} />
      ) : (
        <>
          {order && (
            <button
              type="button"
              onClick={() => setOthersOpen(false)}
              className="flex min-h-9 w-fit items-center gap-1.5 text-sm font-semibold"
            >
              <ChevronLeft className="size-5 shrink-0" aria-hidden />
              {t("orderItems")}
            </button>
          )}
          <BrowseStage badge={badge} />
        </>
      )}
      <ProductDetailsCard />
    </>
  );
}
