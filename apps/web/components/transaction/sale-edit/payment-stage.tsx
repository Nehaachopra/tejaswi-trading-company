"use client";

import { useId } from "react";

import { Switch } from "~/components/ui/switch";
import { rupees } from "~/lib/format";
import { cn } from "~/lib/utils";

import { SALE_TDS_RATE } from "../sale/state";
import { FixedBanner, TypedBanner } from "../shared/amount-banner";
import { BillRows } from "../shared/bill-rows";
import { CreditDays } from "../shared/due-stage";
import { NoTdsRow } from "../shared/no-tds-row";
import { figure, Line, TOTAL_LINE } from "../shared/payment-stage";
import { useSaleEdit } from "./state";

// an edit's payment stage, as an edited purchase's: the old due or old advance (as their account is now), Bill amount
// (edited), Received originally (cash only), then under a line the total: Total due or Total advance. Credit: the credit period
// under it. Cash, a saved customer: Want to receive (needed only with a Total due; past it, an advance), the TDS they
// deducted from it (a switch, its rate once on), then To receive on chestnut under a line. A walk-in has no account:
// what's left is received in full, or what's paid over paid back in full. Where it moves is the next stage, Source
export function PaymentStage() {
  const e = useSaleEdit();
  const { t, tc } = e;
  const tdsLabel = useId();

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
                  key: "receivedOriginally",
                  label: t("edit.originalReceived"),
                  amount: e.editPaid,
                  minus: true,
                },
              ]
        }
      />
      {e.credit ? (
        <Line
          label={
            <label htmlFor="credit-days" className="font-semibold">
              {e.tp("creditPeriod")}
            </label>
          }
          value={<CreditDays days={e.creditDays} setDays={e.setCreditDays} tried={e.tried} />}
        />
      ) : (
        <>
          {e.walkIn ? (
            <NoTdsRow label={tc("sum.tds")} />
          ) : (
            <>
              <TypedBanner
                plain
                id="received-field"
                label={t("wantToReceive")}
                value={e.receivedText}
                onChange={e.typeReceived}
                invalid={e.tried && e.receiveNeeded && e.received === 0 && e.setOff === 0}
                required={e.receiveNeeded && e.setOff === 0}
              />
              {/* the TDS they deducted: a switch, its rate once on, and what it takes off */}
              <Line
                label={
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span id={tdsLabel} className="font-semibold">
                      {tc("sum.tds")}
                    </span>
                    <Switch small on={e.tdsOnIt} onFlip={e.flipTds} labelledBy={tdsLabel} />
                    {e.tdsOnIt && (
                      <span className="tabular text-xs font-semibold">{SALE_TDS_RATE}%</span>
                    )}
                  </span>
                }
                value={
                  <span className={cn(figure, "font-bold")}>
                    {e.tdsAmount > 0 ? `− ${rupees(e.tdsAmount)}` : rupees(0)}
                  </span>
                }
              />
            </>
          )}
          {/* To receive (a walk-in paid over: To pay), under a line as the total's */}
          <div className={TOTAL_LINE}>
            <FixedBanner label={e.movingLabel} amount={e.received} />
          </div>
        </>
      )}
    </div>
  );
}
