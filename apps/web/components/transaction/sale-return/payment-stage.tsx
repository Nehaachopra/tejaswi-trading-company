"use client";

import { FixedBanner } from "../shared/amount-banner";
import { PaymentStage as SharedStage, TOTAL_LINE } from "../shared/payment-stage";
import { BillRows } from "./bill-rows";
import { useReturnEntry } from "./state";

// a refund's payment stage, as a sale's. In cash (a walk-in's always), on the shared one: the old due or advance, the
// return taken off, the total, then To refund under a line (fixed: all of it goes back now). Where it's paid back from
// is the next stage, Source. On credit (a customer's): the same rows, the total being what's left on their account
export function PaymentStage() {
  const e = useReturnEntry();

  // on credit: the rows alone, half the card wide, as a credit sale's (no credit period)
  if (!e.cashRefund)
    return (
      <div className="flex min-w-0 flex-col gap-2.5 sm:w-[calc(50%-1.5rem)]">
        <BillRows />
      </div>
    );

  return (
    <SharedStage
      idPrefix="sale-return"
      breakupLabel=""
      breakup={null}
      amount={e.payBack}
      placed={0}
      leftLabel=""
      nothingLeftLabel=""
      amountBox={
        <div className="flex flex-col gap-2.5">
          <BillRows />
          {/* To refund, under a line as the total's */}
          <div className={TOTAL_LINE}>
            <FixedBanner label={e.t("toRefund")} amount={e.payBack} />
          </div>
        </div>
      }
    />
  );
}
