"use client";

import { StageFoot as SharedFoot } from "../shared/product-lists/parts";
import { usePurchaseEntry } from "./state";

// the end of a purchase's products stages: on to the cart (and from an order's items, Add other products)
export function StageFoot() {
  const { order, othersOpen, showItems, lines, itemsTotal, next, tried, complete, missingOf } = usePurchaseEntry();
  return (
    <SharedFoot
      count={lines.length}
      itemsTotal={itemsTotal}
      onNext={() => void next()}
      missing={tried && !complete.products ? missingOf("products") : null}
      onAddOthers={order && !othersOpen ? () => showItems(true) : null}
    />
  );
}
