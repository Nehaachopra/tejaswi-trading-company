"use client";

import { useTranslations } from "next-intl";
import { useId } from "react";

import { fieldClass } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { Hint } from "~/components/ui/hint";
import { RequiredMark } from "~/components/ui/required-mark";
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
import { BillRows } from "./bill-rows";
import { SALE_TDS_RATE, useSaleEntry } from "./state";

// a row: its name on the left (level with the box's first line), its box on the right, as a receipt's
const underValue = "ml-auto w-[60%]";
function Row({
  label,
  htmlFor,
  children,
}: {
  label: React.ReactNode;
  htmlFor?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-start justify-between gap-3">
      <label htmlFor={htmlFor} className="flex min-h-11 min-w-0 items-center text-sm">
        {label}
      </label>
      <div className="w-[60%] shrink-0 [&_input]:text-right">{children}</div>
    </div>
  );
}

// a part's heading inside the stage (PAN, then Received), as the stage's own name reads
const partHeading = "text-xs font-semibold uppercase tracking-[0.08em] opacity-60";

// a cash sale's payment stage (Received, after the customer), on the shared one. A saved customer's: the old due or old
// advance, Bill amount and Total due, then Want to receive (typed), the TDS they deducted from it (a switch; their PAN is
// asked above once it's on and none is saved) and To receive, what's left to come in. Someone new pays the bill: the same
// rows, then To receive (the bill). Where it came in is the next stage, Source
export function PaymentStage() {
  const e = useSaleEntry();
  const { t, tc, tried, total, received, tdsCan, tdsOnIt, panNeeded } = e;
  const tp = useTranslations("transactions.other.partyForm");
  const tdsLabel = useId();
  const filled = received > 0;
  const amountBad = tried && received === 0 && e.setOff === 0;
  const panBad = tried && panNeeded && !/^[A-Z]{5}\d{4}[A-Z]$/.test(e.pan);
  // their PAN is asked: TDS on, an amount in, none saved
  const askPan = tdsCan && filled && panNeeded;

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
          {/* their PAN (TDS on, an amount in, none saved): under its own heading above the Received heading (the
              stage's own name is hidden then) */}
          {askPan && (
            <PanPart
              pan={e.pan}
              setPan={e.setPan}
              bad={panBad}
              hint={tp("panCutsTds", { from: NO_PAN_TDS, to: SALE_TDS_RATE })}
            />
          )}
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
        <div className="flex flex-col gap-2.5">
          {(tdsCan || !e.exchange) && <BillRows />}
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
          {/* To receive, under a line as Total due's */}
          {(tdsCan || received > 0) && (
            <div className={TOTAL_LINE}>
              <FixedBanner label={t("toReceiveOnly")} amount={received} />
            </div>
          )}
        </div>
      }
    />
  );
}

// what a buyer deducts on goods with no PAN given (section 194Q)
const NO_PAN_TDS = 5;

// the customer's PAN (TDS on, an amount in, none saved): under its own heading, above the Received heading (the stage's
// own name is hidden then). The sale's and its edit's; `hint`: a line under the box (the new sale's: what a PAN cuts the TDS to)
export function PanPart({
  pan,
  setPan,
  bad,
  hint,
}: {
  pan: string;
  setPan: (v: string) => void;
  bad: boolean;
  hint?: string;
}) {
  const t = useTranslations("transactions.sale");
  return (
    <>
      <section className="flex min-w-0 flex-col gap-2.5 sm:max-w-[calc(50%-1.5rem)]">
        <h3 className={partHeading}>PAN</h3>
        <Row
          htmlFor="pan-field"
          label={
            <>
              {t("pan")}
              <RequiredMark />
            </>
          }
        >
          <input
            id="pan-field"
            value={pan}
            maxLength={10}
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            placeholder="ABCDE1234F"
            onChange={(ev) =>
              setPan(
                ev.target.value
                  .toUpperCase()
                  .replace(/[^A-Z0-9]/g, "")
                  .slice(0, 10),
              )
            }
            aria-invalid={bad || undefined}
            className={cn(
              "tabular min-h-11 w-full min-w-0 px-3 text-base uppercase placeholder:text-chestnut/60",
              fieldClass(bad),
            )}
          />
        </Row>
        {bad ? (
          <FieldMessage className={cn("mt-0", underValue)}>{t("panBad")}</FieldMessage>
        ) : (
          hint && pan.length < 10 && <Hint className={cn("text-xs", underValue)}>{hint}</Hint>
        )}
      </section>
      <h3 className={cn(partHeading, "-mb-2")}>{t("steps.received")}</h3>
    </>
  );
}
