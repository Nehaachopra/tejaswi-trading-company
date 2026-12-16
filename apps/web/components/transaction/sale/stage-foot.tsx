"use client";

import { StageFoot as SharedFoot } from "../shared/product-lists/parts";
import { useSaleEntry } from "./state";

// the end of a sale's products stages: on to the cart (and from an order's items, Add other products; from other
// products, back to Order items)
export function StageFoot() {
  const {
    order,
    othersOpen,
    showItems,
    cartRows,
    itemsTotal,
    next,
    checking,
    tried,
    complete,
    missingOf,
  } = useSaleEntry();
  return (
    <SharedFoot
      count={cartRows.length}
      itemsTotal={itemsTotal}
      onNext={() => void next()}
      busy={checking}
      missing={tried && !complete.products ? missingOf("products") : null}
      onAddOthers={order && !othersOpen ? () => showItems(true) : null}
      // (other products on an order: back to its items)
      onOrderItems={order && othersOpen ? () => showItems(false) : null}
    />
  );
}
