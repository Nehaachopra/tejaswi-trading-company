"use client";

import { useTranslations } from "next-intl";

import { type LeftItem, LeftLine } from "./payment-stage";

// what their account had before this bill: an advance or else the old due, ₹0 too. `unknown`: not known to who's filling it in, "–"
export type AccountBefore = { kind: "due" | "advance"; amount: number; unknown: boolean };

// the rows a sale's and a purchase's payment stages open with, with nothing to open, cash and credit, for one saved and
// someone new: the old due or the old advance their account had, the bill amount, then the total due under a line (an
// advance taken off in cash, as much as the bill takes; on credit it stays as it is). `paid`: rows between the bill and
// the total (an edit's Paid originally). A total under ₹0 (an edit paid over) reads Total advance
export function BillRows({
  before,
  bill,
  due,
  paid = [],
}: {
  before: AccountBefore;
  bill: number;
  due: number;
  paid?: LeftItem[];
}) {
  const t = useTranslations("transactions.sale");
  const rows: LeftItem[] = [
    {
      key: "account",
      label: t(before.kind === "advance" ? "oldAdvance" : "oldDue"),
      amount: before.amount,
      // (no − before it: "Old advance" says it comes off)
      unknown: before.unknown,
    },
    { key: "bill", label: t("billAmount"), amount: bill },
    ...paid,
    {
      key: "total",
      label: t(due < 0 ? "totalAdvance" : "totalDue"),
      amount: Math.abs(due),
      total: true,
      unknown: before.unknown,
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
