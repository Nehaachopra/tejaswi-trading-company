"use client";

import { packLabel, titleCase } from "~/lib/format";

import { type ReactNode, useState } from "react";

import { type Pack, productTitle } from "../../product/products/product-tile";
import { OrderItemTile } from "../shared/order-item-tile";
import { type OrderEntry, OrderItems } from "../shared/product-lists/order-items";
import { AddOthersButton, PartHeading, StageBox } from "../shared/product-lists/parts";
import { BrowseStage } from "./browse-stage";
import { StageFoot } from "./stage-foot";
import { useSaleEntry } from "./state";

// a dispatch on a sale order, on the shared list: a card for each item the order still waits for and the cart doesn't
// have. An item with its brand: the same card as any sale's. One of any brand: no name, price or photo; its Add opens
// the popup that shares it out among the brands. What has no stock left comes last, greyed out with "Out of stock"
export function OrderStage({ badge }: { badge: (pack: Pack) => ReactNode }) {
  const {
    t,
    products,
    order,
    lines,
    packOf,
    freeOf,
    itemLeft,
    anyLineOf,
    anyPart,
    ownPart,
    freeForAny,
    cartRows,
    setCardFor,
    openChoices,
    orderBrowse,
    setOrderBrowse,
    onOrder,
  } = useSaleEntry();
  // other products: shown once Add other products is tapped (already, with one of them in the cart)
  const [othersShown, setOthersShown] = useState(() => lines.some((l) => !onOrder(l.productId)));

  // what's still to add: each item with its product (one with a brand), and whether any of it can be sold now. One in
  // the cart leaves the list, unless the order needs more of it and there's none left to send: it stays, "Out of stock"
  const items = (order?.lines ?? [])
    .filter((l) => itemLeft(l) > 0)
    .flatMap((l): OrderEntry[] => {
      const product = l.productId ? packOf(l.productId) : null;
      // the products that can go for it, and how many of each the cart sends for it and how many more there are
      const packs = l.productId
        ? product
          ? [product.pack]
          : []
        : products.flatMap((g) =>
            g.packs.filter((p) => p.gstPercent != null && anyLineOf(p.productId)?.id === l.id),
          );
      let sent = 0;
      let more = 0;
      for (const p of packs) {
        const line = lines.find((c) => c.productId === p.productId);
        const part = line ? (l.productId ? ownPart(line) : anyPart(line)) : null;
        const going = Number(part?.quantity) || 0;
        sent += going;
        // (a named product's free packs: less all the cart sends of it)
        const free = l.productId
          ? freeOf(p) - (Number(line?.quantity) || 0)
          : freeForAny(p) - going;
        if (p.gstPercent != null) more += Math.max(0, free);
      }
      if (sent >= itemLeft(l) || (sent > 0 && more > 0)) return [];
      const inStock = more > 0;
      return [
        {
          line: l,
          brand: l.productId ? (product?.group.brand ?? l.title) : null,
          canAdd: inStock,
          // as a godown's tile: the pack size and category | sub-category, then how many are still to go and Add
          card: (
            <OrderItemTile
              key={l.id}
              size={packLabel(l.packSize, l.packSizeCode, l.packCount)}
              // (a named product's name; one made inactive or deleted since: its name, and that it can't be sold)
              name={product ? productTitle(product.group) : l.productId ? titleCase(l.title) : null}
              under={`${titleCase(l.category)} | ${titleCase(l.subCategory)}`}
              remaining={itemLeft(l) - sent}
              off={
                product
                  ? inStock
                    ? null
                    : t("outOfStock")
                  : inStock
                    ? null
                    : t(l.productId ? "notAvailable" : "outOfStock")
              }
              actionLabel={t("add")}
              onAction={() => (product ? setCardFor(product.pack.productId) : openChoices(l.id))}
            />
          ),
        },
      ];
    });

  // the order's items, then under them other products, each part with its heading and its own filters, in one box
  // that scrolls; the Cart under it
  return (
    <div className="flex flex-col gap-4">
      <StageBox>
        <div className="flex flex-col gap-3">
          <PartHeading label={t("orderItems")} />
          <OrderItems
            flat
            items={items}
            cartCount={cartRows.length}
            browse={orderBrowse}
            setBrowse={setOrderBrowse}
          />
        </div>
        {/* Add other products under the last row of the order's items; once tapped, other products under a line */}
        {othersShown ? (
          <div className="mt-4 border-t border-chestnut/15 pt-4">
            <BrowseStage nested badge={badge} />
          </div>
        ) : (
          <AddOthersButton onClick={() => setOthersShown(true)} className="flex w-full sm:w-fit" />
        )}
      </StageBox>
      <StageFoot />
    </div>
  );
}
