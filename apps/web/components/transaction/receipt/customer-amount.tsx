"use client";

import { useTranslations } from "next-intl";

import { Switch } from "~/components/ui/switch";
import { rupees } from "~/lib/format";
import { cn } from "~/lib/utils";

import { FixedBanner, TypedBanner } from "../shared/amount-banner";
import { NoTdsRow } from "../shared/no-tds-row";
import { figure, Line, LeftLine, PaymentStage as SharedStage, TOTAL_LINE } from "../shared/payment-stage";
import { useReceiptEntry } from "./state";

// the Amount stage of a receipt from a customer, laid out as a sale's Payment: four rows. Total due (or Total advance)
// on their account, Want to receive (typed, before TDS), the TDS they deducted (a switch) and To receive under a line.
// Where it came in is the Source table beside it (receipt/source-stage.tsx)
export function CustomerAmount() {
  const {
    tc,
    amount,
    typeAmount,
    tried,
    value,
    total,
    owes,
    heldAdvance,
    fromCustomer,
    tdsCan,
    tdsOnIt,
    setTdsOnIt,
    tdsValue,
    tdsAmount,
    tdsLabel,
    editing,
  } = useReceiptEntry();
  const ts = useTranslations("transactions.sale");
  // (staff don't see balances: "–")
  const onAdvance = owes === 0 && heldAdvance > 0;

  return (
    <SharedStage
      idPrefix="customer-receipt"
      breakupLabel=""
      breakup={null}
      amount={value}
      placed={0}
      leftLabel=""
      nothingLeftLabel=""
      amountBox={
        <div className="flex flex-col gap-2.5">
          {/* their account before this: the due, or the advance with us */}
          <LeftLine
            item={{
              key: "account",
              label: ts(onAdvance ? "totalAdvance" : "totalDue"),
              amount: onAdvance ? heldAdvance : owes,
              unknown: !fromCustomer,
            }}
          />
          {/* Want to receive: typed, before TDS (an edit: as saved) */}
          {editing ? (
            <LeftLine item={{ key: "want", label: ts("wantToReceive"), amount: total }} />
          ) : (
            <TypedBanner
              plain
              id="amount-field"
              label={ts("wantToReceive")}
              value={amount}
              onChange={typeAmount}
              invalid={tried && value === 0}
              required
            />
          )}
          {/* the TDS they deducted: a switch, its rate once on, and what it takes off */}
          {tdsCan ? (
            <Line
              label={
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span id={tdsLabel} className="font-semibold">
                    {tc("sum.tds")}
                  </span>
                  {!editing && <Switch small on={tdsOnIt} onFlip={setTdsOnIt} labelledBy={tdsLabel} />}
                  {tdsOnIt && <span className="tabular text-xs font-semibold">{tdsValue}%</span>}
                </span>
              }
              value={
                <span className={cn(figure, "font-bold")}>
                  {tdsAmount > 0 ? `− ${rupees(tdsAmount)}` : rupees(0)}
                </span>
              }
            />
          ) : (
            <NoTdsRow label={tc("sum.tds")} />
          )}
          {/* To receive, under a line */}
          <div className={TOTAL_LINE}>
            <FixedBanner label={ts("toReceiveOnly")} amount={value} />
          </div>
        </div>
      }
    />
  );
}
