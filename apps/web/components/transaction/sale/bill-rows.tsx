"use client";

import { type LeftItem, LeftLine } from "../shared/payment-stage";
import { useSaleEntry } from "./state";

// the rows both payment stages open with, with nothing to open, cash and credit, a saved customer's and someone new's: the old due or the old
// advance their account had before this sale (₹0 too), the bill amount, then the total due under a line (an advance taken
// off in cash, as much as the bill takes; on credit it stays theirs)
export function BillRows() {
  const { t, total, dueNow, accountBefore, setOff } = useSaleEntry();
  const rows: LeftItem[] = [
    {
      key: "account",
      label: t(accountBefore.kind === "advance" ? "oldAdvance" : "oldDue"),
      amount: accountBefore.amount,
      unknown: accountBefore.unknown,
      minus: setOff > 0,
    },
    { key: "bill", label: t("billAmount"), amount: total },
    { key: "total", label: t("totalDue"), amount: dueNow, total: true, unknown: accountBefore.unknown },
  ];
  return (
    <div className="flex flex-col gap-1">
      {rows.map((l) => (
        <LeftLine key={l.key} item={l} />
      ))}
    </div>
  );
}
