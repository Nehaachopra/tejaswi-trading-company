"use client";

import { useState } from "react";

import { packLabel, titleCase } from "~/lib/format";

import { productTitle } from "../../product/products/product-tile";
import { OrderItemTile } from "../shared/order-item-tile";
import { type OrderEntry, OrderItems } from "../shared/product-lists/order-items";
import { AddOthersButton, PartHeading, StageBox } from "../shared/product-lists/parts";
import { BrowseStage } from "./browse-stage";
import { OrderBrandPopup } from "./order-brand-popup";
import { StageFoot } from "./stage-foot";
import { usePurchaseEntry } from "./state";

// an arrival on a purchase order, on the shared list (as a dispatch on a sale order): a card for each item the order
// still waits for and the cart doesn't have, with how many packs are left to come. An older order's item with its brand:
// the product's card. One of any brand: its Add opens the popup that shares it out among the brands; with no product of
// its size yet, + Brand makes one from the bill first
export function OrderStage() {
  const {
    ts,
    products,
    order,
    lines,
    packOf,
    buyable,
    orderLine,
    setCardFor,
    openChoices,
    orderBrowse,
    setOrderBrowse,
  } = usePurchaseEntry();
  // other products: shown once Add other products is tapped (already, with one of them in the cart)
  const [othersShown, setOthersShown] = useState(() =>
    lines.some((l) => orderLine(l.productId) === null),
  );
  // the order's item its first brand is being added to
  const [brandFor, setBrandFor] = useState<string | null>(null);
  const item = order?.lines.find((l) => l.id === brandFor);

  const items = (order?.lines ?? [])
    .filter(
      (l) => l.quantity > l.received && !lines.some((c) => orderLine(c.productId)?.id === l.id),
    )
    .map((l): OrderEntry => {
      const found = l.productId ? packOf(l.productId) : null;
      const product = found && buyable(found.pack) ? found : null;
      // (one of any brand: whether there's a product of its size to buy)
      const anyBrand = products.some((g) =>
        g.packs.some((p) => buyable(p) && orderLine(p.productId)?.id === l.id),
      );
      const left = l.quantity - l.received;
      return {
        line: l,
        brand: l.productId ? (product?.group.brand ?? l.title) : null,
        canAdd: l.productId === null || product !== null,
        // as a godown's tile: the pack size and category | sub-category, then how many are still to come and Add
        card: (
          <OrderItemTile
            key={l.id}
            size={packLabel(l.packSize, l.packSizeCode, l.packCount)}
            // (a named product's name; one made inactive or deleted since: its name, and that it can't be bought)
            name={product ? productTitle(product.group) : l.productId ? titleCase(l.title) : null}
            under={`${titleCase(l.category)} | ${titleCase(l.subCategory)}`}
            remaining={left}
            off={!product && l.productId ? ts("notAvailable") : null}
            actionLabel={ts(product || anyBrand ? "add" : "brand")}
            onAction={() =>
              product
                ? setCardFor(product.pack.productId)
                : anyBrand
                  ? openChoices(l.id)
                  : setBrandFor(l.id)
            }
          />
        ),
      };
    });

  // the order's items, then under them other products, each part with its heading and its own filters, in one box
  // that scrolls; the Cart under it
  return (
    <div className="flex flex-col gap-4">
      <StageBox>
        <div className="flex flex-col gap-3">
          <PartHeading label={ts("orderItems")} />
          <OrderItems
            flat
            items={items}
            cartCount={lines.length}
            browse={orderBrowse}
            setBrowse={setOrderBrowse}
          />
        </div>
        {/* Add other products under the last row of the order's items; once tapped, other products under a line */}
        {othersShown ? (
          <div className="mt-4 border-t border-chestnut/15 pt-4">
            <BrowseStage nested />
          </div>
        ) : (
          <AddOthersButton onClick={() => setOthersShown(true)} className="flex w-full sm:w-fit" />
        )}
      </StageBox>
      <StageFoot />
      {item && (
        <OrderBrandPopup
          item={item}
          onClose={() => setBrandFor(null)}
          onAdded={(productId) => {
            setBrandFor(null);
            openChoices(item.id, productId);
          }}
        />
      )}
    </div>
  );
}
