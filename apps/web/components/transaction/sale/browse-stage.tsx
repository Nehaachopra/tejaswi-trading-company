"use client";

import type { ReactNode } from "react";

import type { Pack } from "../../product/products/product-tile";
import { BrowseProducts } from "../shared/product-lists/browse-products";
import { PartHeading } from "../shared/product-lists/parts";
import { StageFoot } from "./stage-foot";
import { useSaleEntry } from "./state";

// the products of a sale that's not on an order (or past the order's items, on one that is), on the shared list: every
// pack size that can be sold once in stock (it has a GST %). A dispatch: not what the order has (any brand's too), which
// goes from its own items
// (`nested`: under the order's items in their stage's box, with its own heading and filters; the stage has the Cart)
export function BrowseStage({
  badge,
  nested = false,
}: {
  badge: (pack: Pack) => ReactNode;
  nested?: boolean;
}) {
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
  const listed = products.map((g) => ({
    ...g,
    packs: g.packs.filter((p) => p.gstPercent != null && !onOrder(p.productId)),
  }));
  return (
    <div className="flex flex-col gap-4">
      {nested && <PartHeading label={t("otherProducts")} />}
      <BrowseProducts
        products={listed}
        flat={nested}
        inCart={lines.map((l) => l.productId)}
        canAdd={sellable}
        onAdd={setCardFor}
        badge={badge}
        browse={browse}
        setBrowse={setBrowse}
        empty={t("noProducts")}
        backAbove={!!order && othersOpen}
      />
      {!nested && <StageFoot />}
    </div>
  );
}
