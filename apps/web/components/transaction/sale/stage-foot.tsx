"use client";

import { StageFoot as SharedFoot } from "../shared/product-lists/parts";
import { useSaleEntry } from "./state";

// the end of a sale's products stage: on to the cart (an order's items and other products are on one stage)
export function StageFoot() {
  const { cartRows, itemsTotal, next, checking, tried, complete, missingOf } = useSaleEntry();
  return (
    <SharedFoot
      count={cartRows.length}
      itemsTotal={itemsTotal}
      onNext={() => void next()}
      busy={checking}
      missing={tried && !complete.products ? missingOf("products") : null}
    />
  );
}
