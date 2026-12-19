"use client";

import { useState } from "react";

import { FieldMessage } from "~/components/ui/field-message";
import { rupees } from "~/lib/format";

import { FixedBanner, TypedBanner } from "../shared/amount-banner";
import { BillRows } from "../shared/bill-rows";
import { CreditDays } from "../shared/due-stage";
import { NoTdsRow } from "../shared/no-tds-row";
import { Line, TOTAL_LINE } from "../shared/payment-stage";
import { usePurchaseEdit } from "./state";

// an edit's payment stage, as a purchase's: the old due or old advance (as their account is now), Bill amount (edited),
// Paid originally (cash only), then under a line the total: Total due or Total advance. Credit: the credit period under it. Cash:
// Want to pay (never more than cash and the banks hold together; typing past it is cut there with a warning; needed
// only with a Total due), the TDS row (₹0), then To pay on chestnut under a line. Where it's paid from is the next
// stage, Source
export function PaymentStage() {
  const e = usePurchaseEdit();
  // typed past what cash and the banks hold: cut to it, and it says so (until typed again)
  const [cut, setCut] = useState(false);

  return (
    <div className="flex min-w-0 flex-col gap-2.5 sm:w-[calc(50%-1.5rem)]">
      <BillRows
        before={e.accountBefore}
        bill={e.total}
        due={e.totalLeft}
        paid={
          e.credit
            ? []
            : [
                {
                  key: "paidOriginally",
                  label: e.te("paidOriginally"),
                  amount: e.paid,
                  minus: true,
                },
              ]
        }
      />
      {e.credit ? (
        <Line
          label={
            <label htmlFor="credit-days" className="font-semibold">
              {e.t("creditPeriod")}
            </label>
          }
          value={<CreditDays days={e.creditDays} setDays={e.setCreditDays} tried={e.tried} />}
        />
      ) : (
        e.paying && (
          <>
            <TypedBanner
              plain
              id="paid-field"
              label={e.t("wantToPay")}
              value={e.paidText}
              onChange={(v) => {
                setCut(false);
                e.typePaid(v);
              }}
              max={e.payCap ?? undefined}
              onCapped={() => setCut(true)}
              invalid={e.tried && e.payNeeded && e.payNow === 0 && e.setOff === 0}
              required={e.payNeeded && e.setOff === 0}
            />
            {cut && e.payCap !== null && (
              <Line
                value={
                  <FieldMessage tone="warning" className="mt-0">
                    {e.tpf("capOnly", { amount: rupees(e.payCap) })}
                  </FieldMessage>
                }
              />
            )}
            {/* no TDS on a purchase bill: its row reads ₹0 with no switch, as a sale's */}
            <NoTdsRow label={e.tc("sum.tds")} />
            {/* To pay on chestnut, under a line as the total's, as a purchase's */}
            <div className={TOTAL_LINE}>
              <FixedBanner label={e.t("toPayAmount")} amount={e.moving} />
            </div>
          </>
        )
      )}
    </div>
  );
}
