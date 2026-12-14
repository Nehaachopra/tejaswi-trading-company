"use client";

import { useState } from "react";

import { NewProductCard } from "../shared/new-product-card";
import { PackCount } from "../shared/pack-count";
import { BrowseProducts } from "../shared/product-lists/browse-products";
import { StageFoot } from "./stage-foot";
import { usePurchaseEntry } from "./state";

// a purchase's products (or past the order's items, on an arrival), on the shared list: every pack size that can be
// bought (it has a GST %), with how many there are now. An arrival: not what the order has (any brand's too), which comes
// from its own items. The admin's last card adds a new product
export function BrowseStage() {
  const { t, ts, heldNow, isAdmin, products, lines, buyable, order, orderLine, setCardFor, openItem, browse, setBrowse } = usePurchaseEntry();
  const [adding, setAdding] = useState(false);
  return (
    <div className="flex flex-col gap-4">
      <BrowseProducts
        products={products.map((g) => ({
          ...g,
          packs: g.packs.filter((p) => buyable(p) && orderLine(p.productId) === null),
        }))}
        inCart={lines.map((l) => l.productId)}
        canAdd={() => true}
        onAdd={setCardFor}
        badge={(p) => <PackCount n={heldNow(p.productId)} label={ts("quantity")} />}
        browse={browse}
        setBrowse={setBrowse}
        empty={t(order ? "noOthers" : "noProducts")}
        backAbove={!!order}
        extra={
          isAdmin && (
            // (one of an item the order waits for goes on that item)
            <NewProductCard
              tileClassName="min-w-0"
              open={adding}
              onOpen={() => setAdding(true)}
              onClose={() => setAdding(false)}
              onCreated={openItem}
            />
          )
        }
      />
      <StageFoot />
    </div>
  );
}
