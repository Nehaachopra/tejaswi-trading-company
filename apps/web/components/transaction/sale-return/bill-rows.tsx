"use client";

import { type LeftItem, LeftLine } from "../shared/payment-stage";
import { useReturnEntry } from "./state";

// a return's payment rows, cash and credit, as a sale's: the old due or the old advance their account had (₹0 too),
// the return taken off (with an item replaced: only what's refunded), then the total due under a line (a total under
// ₹0 reads Total advance)
export function BillRows() {
  const { t, ts, hasReplace, refund, accountBefore, dueAfter } = useReturnEntry();
  const rows: LeftItem[] = [
    {
      key: "account",
      label: ts(accountBefore.kind === "advance" ? "oldAdvance" : "oldDue"),
      amount: accountBefore.amount,
      unknown: accountBefore.unknown,
    },
    {
      key: "return",
      label: hasReplace ? t("steps.refund") : t("returnAmount"),
      amount: refund,
      minus: true,
    },
    {
      key: "total",
      label: ts(dueAfter < 0 ? "totalAdvance" : "totalDue"),
      amount: Math.abs(dueAfter),
      total: true,
      unknown: accountBefore.unknown,
    },
  ];
  return (
    <div className="flex flex-col gap-1">
      {rows.map((l) => (
        <LeftLine key={l.key} item={l} />
      ))}
    </div>
  );
}
