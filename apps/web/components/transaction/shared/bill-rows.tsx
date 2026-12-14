"use client";

import { useTranslations } from "next-intl";

import { type LeftItem, LeftLine } from "./payment-stage";

// what their account had before this bill: an advance or else the old due, ₹0 too. `unknown`: not known to who's filling it in, "–"
export type AccountBefore = { kind: "due" | "advance"; amount: number; unknown: boolean };

// the rows a sale's and a purchase's payment stages open with, with nothing to open, cash and credit, for one saved and
// someone new: the old due or the old advance their account had, the bill amount, then the total due under a line (an
// advance taken off in cash, as much as the bill takes; on credit it stays as it is)
export function BillRows({
  before,
  bill,
  due,
  setOff,
}: {
  before: AccountBefore;
  bill: number;
  due: number;
  // how much of the advance comes off it
  setOff: number;
}) {
  const t = useTranslations("transactions.sale");
  const rows: LeftItem[] = [
    {
      key: "account",
      label: t(before.kind === "advance" ? "oldAdvance" : "oldDue"),
      amount: before.amount,
      unknown: before.unknown,
      minus: setOff > 0,
    },
    { key: "bill", label: t("billAmount"), amount: bill },
    { key: "total", label: t("totalDue"), amount: due, total: true, unknown: before.unknown },
  ];
  return (
    <div className="flex flex-col gap-1">
      {rows.map((l) => (
        <LeftLine key={l.key} item={l} />
      ))}
    </div>
  );
}
