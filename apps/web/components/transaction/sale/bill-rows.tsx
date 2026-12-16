"use client";

import { BillRows as SharedRows } from "../shared/bill-rows";
import { useSaleEntry } from "./state";

// a sale's, cash and credit
export function BillRows() {
  const { total, dueNow, accountBefore } = useSaleEntry();
  return <SharedRows before={accountBefore} bill={total} due={dueNow} />;
}
