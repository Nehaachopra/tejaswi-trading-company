"use client";

import { useId } from "react";

import { Switch } from "~/components/ui/switch";
import { rupees } from "~/lib/format";
import { cn } from "~/lib/utils";

import { FixedBanner, TypedBanner } from "../shared/amount-banner";
import {
  Figure,
  figure,
  Line,
  PaymentStage as SharedStage,
  TOTAL_LINE,
} from "../shared/payment-stage";
import { NoTdsRow } from "../shared/no-tds-row";
import { BillRows } from "./bill-rows";
import { SALE_TDS_RATE, useSaleEntry } from "./state";

// a cash sale's payment stage (Received, after the customer), on the shared one. A saved customer's: the old due or old
// advance, Bill amount and Total due, then Want to receive (typed), the TDS they deducted from it (a switch; they deduct
// it against our PAN, nothing of theirs is asked) and To receive, what's left to come in. Someone new pays the bill: the same
// rows, then To receive (the bill). Where it came in is the next stage, Source
export function PaymentStage() {
  const e = useSaleEntry();
  const { t, tc, tried, total, received, tdsCan, tdsOnIt } = e;
  const tdsLabel = useId();
  const amountBad = tried && received === 0 && e.setOff === 0;

  return (
    <SharedStage
      idPrefix="sale"
      breakupLabel=""
      breakup={null}
      amount={received}
      placed={0}
      leftLabel=""
      nothingLeftLabel=""
      top={
        <>
          {/* an exchange's walk-in: the bill and the return taken off it; what the return has over the bill is paid
              back in cash */}
          {!tdsCan && e.exchange && (
            <div className="flex flex-col gap-2 sm:w-[calc(50%-1.5rem)]">
              <Figure label={t("oldDue")} amount={rupees(0)} />
              <Figure label={t("exchange.bill")} amount={rupees(total)} />
              <Figure label={t("exchange.return")} amount={`− ${rupees(e.exchangeIn)}`} />
              {e.exchangePayBack > 0 && (
                <Figure strong label={t("exchange.payBack")} amount={rupees(e.exchangePayBack)} />
              )}
            </div>
          )}
        </>
      }
      amountBox={
        // no row has a mic or an arrow here: the empty column at their right end goes, the figures up to the edge
        <div className="flex flex-col gap-2.5 [&_[data-slot]:empty]:hidden">
          {(tdsCan || !e.exchange) && <BillRows />}
          {/* someone new (not an exchange): TDS can't apply, so its row reads ₹0 with no switch */}
          {!tdsCan && !e.exchange && <NoTdsRow label={tc("sum.tds")} />}
          {tdsCan && (
            <>
              <TypedBanner
                id="received-field"
                label={t("wantToReceive")}
                value={e.receivedText}
                onChange={e.typeReceived}
                invalid={amountBad}
                required={e.setOff === 0}
              />
              {/* the TDS they deducted: a switch, its rate once on, and what it takes off */}
              <Line
                label={
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span id={tdsLabel} className="font-semibold">
                      {tc("sum.tds")}
                    </span>
                    <Switch small on={tdsOnIt} onFlip={e.flipTds} labelledBy={tdsLabel} />
                    {tdsOnIt && (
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
          {/* To receive, under a line as Total due's: always, ₹0 too (a ₹0 bill) */}
          <div className={TOTAL_LINE}>
            <FixedBanner label={t("toReceiveOnly")} amount={received} />
          </div>
        </div>
      }
    />
  );
}
