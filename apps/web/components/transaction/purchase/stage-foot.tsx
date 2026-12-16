"use client";

import { StageFoot as SharedFoot } from "../shared/product-lists/parts";
import { usePurchaseEntry } from "./state";

// the end of a purchase's products stage: on to the cart (an order's items and other products are on one stage)
export function StageFoot() {
  const { lines, itemsTotal, next, checking, tried, complete, missingOf } = usePurchaseEntry();
  return (
    <SharedFoot
      count={lines.length}
      itemsTotal={itemsTotal}
      onNext={() => void next()}
      busy={checking}
      missing={tried && !complete.products ? missingOf("products") : null}
    />
  );
}
