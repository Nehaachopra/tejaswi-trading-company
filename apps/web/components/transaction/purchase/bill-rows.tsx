"use client";

import { BillRows as SharedRows } from "../shared/bill-rows";
import { usePurchaseEntry } from "./state";

// a purchase's, cash and credit
export function BillRows() {
  const { total, dueNow, accountBefore } = usePurchaseEntry();
  return <SharedRows before={accountBefore} bill={total} due={dueNow} />;
}
