"use client";

import { useState } from "react";

import { FieldMessage } from "~/components/ui/field-message";
import { rupees } from "~/lib/format";

import { FixedBanner, TypedBanner } from "../shared/amount-banner";
import { Line, TOTAL_LINE } from "../shared/payment-stage";
import { NoTdsRow } from "../shared/no-tds-row";
import { BillRows } from "./bill-rows";
import { usePurchaseEntry } from "./state";

// a cash purchase's payment stage, as a cash sale's: the old due or old advance, Bill amount and Total due, then Want to
// pay (typed, never more than cash and the banks hold together: typing past it is cut there with a warning) and To pay on
// chestnut under a line. Where it's paid from is the next stage, Source
export function PaymentStage() {
  const { t, tc, tpf, tried, paid, paidText, typePaid, payCap, setOff } = usePurchaseEntry();
  // typed past what cash and the banks hold: cut to it, and it says so (until typed again)
  const [cut, setCut] = useState(false);
  return (
    <div className="flex min-w-0 flex-col gap-2.5 sm:w-[calc(50%-1.5rem)]">
      <BillRows />
      <TypedBanner
        plain
        id="paid-field"
        label={t("wantToPay")}
        value={paidText}
        onChange={(v) => {
          setCut(false);
          typePaid(v);
        }}
        max={payCap ?? undefined}
        onCapped={() => setCut(true)}
        invalid={tried && paid === 0 && setOff === 0}
        required={setOff === 0}
      />
      {cut && payCap !== null && (
        <Line
          value={
            <FieldMessage tone="warning" className="mt-0">
              {tpf("capOnly", { amount: rupees(payCap) })}
            </FieldMessage>
          }
        />
      )}
      {/* no TDS on a purchase bill: its row reads ₹0 with no switch, as a sale's */}
      <NoTdsRow label={tc("sum.tds")} />
      {/* To pay, under a line as Total due's */}
      <div className={TOTAL_LINE}>
        <FixedBanner label={t("toPayAmount")} amount={paid} />
      </div>
    </div>
  );
}
