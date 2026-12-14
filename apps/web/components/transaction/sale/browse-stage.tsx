"use client";

import type { ReactNode } from "react";

import type { Pack } from "../../product/products/product-tile";
import { BrowseProducts } from "../shared/product-lists/browse-products";
import { StageFoot } from "./stage-foot";
import { useSaleEntry } from "./state";

// the products of a sale that's not on an order (or past the order's items, on one that is), on the shared list: every
// pack size that can be sold once in stock (it has a GST %). A dispatch: not what the order has (any brand's too), which
// goes from its own items
export function BrowseStage({ badge }: { badge: (pack: Pack) => ReactNode }) {
  const {
    t,
    products,
    lines,
    setCardFor,
    sellable,
    order,
    othersOpen,
    onOrder,
    browse,
    setBrowse,
  } = useSaleEntry();
  return (
    <div className="flex flex-col gap-4">
      <BrowseProducts
        products={products.map((g) => ({
          ...g,
          packs: g.packs.filter((p) => p.gstPercent != null && !onOrder(p.productId)),
        }))}
        inCart={lines.map((l) => l.productId)}
        canAdd={sellable}
        onAdd={setCardFor}
        badge={badge}
        browse={browse}
        setBrowse={setBrowse}
        empty={t("noProducts")}
        backAbove={!!order && othersOpen}
      />
      <StageFoot />
    </div>
  );
}
