"use client";

import { SCRAP_GST } from "@repo/trpc/client";
import { rupees } from "~/lib/format";

import { TypedBanner } from "../shared/amount-banner";
import { Figure, LeftRow, PaymentStage as SharedStage } from "../shared/payment-stage";
import { useReceiptCards } from "./received-into";
import { useReceiptEntry } from "./state";

// other income's Amount stage, laid out as a loan received's without a due: the amount typed, To receive, then Left to
// receive with its slider and the cards. A scrap sale's To receive has its arrow: the price before GST and the GST
// taken out of it on the right
export function OtherIncomeAmount() {
  const { editing, t, tc, amount, typeAmount, tried, value, into, gridPlaces, scrapGst } = useReceiptEntry();
  // an edit (History): what came in stays as saved, so no box, and To receive reads Received
  const receiveLabel = editing ? t("received") : t("toReceive");
  // the cards, their meter outside them, once it's coming into a bank (no account kept: all cash, no cards)
  const cardsApi = { ...useReceiptCards(), meterOutside: true };
  // (an edit always shows them, all cash too: the places as saved)
  const usesBank = into === "bank" || into === "both" || editing;
  const placed = Math.round(gridPlaces.reduce((sum, p) => sum + p.amount, 0) * 100) / 100;

  // a scrap sale's breakup: the price before GST, the GST added, To receive on chestnut
  const scrapRows = scrapGst && (
    <>
      <Figure label={t("scrapPrice")} amount={rupees(scrapGst.taxable / 100)} />
      <Figure
        label={t("scrapGst", { rate: SCRAP_GST.rate })}
        amount={`+ ${rupees((scrapGst.cgst + scrapGst.sgst + scrapGst.igst) / 100)}`}
      />
      <LeftRow label={receiveLabel} amount={value} />
    </>
  );

  return (
    <SharedStage
      idPrefix="other-income"
      breakup={null}
      breakupLabel={receiveLabel}
      // the amount, typed (or said into its mic)
      amountBox={editing ? null : (arrow) => (
        <TypedBanner
          slot={arrow}
          id="amount-field"
          label={tc("q.amount")}
          value={amount}
          onChange={typeAmount}
          invalid={tried && value === 0}
        />
      )}
      headings
      // To receive: the amount itself; a scrap sale's opens its GST breakup
      second={{
        label: <span className="font-semibold">{receiveLabel}</span>,
        value: (
          <span className="tabular flex min-h-14 items-center justify-end break-all rounded-control bg-chestnut px-4 pt-1 font-heading text-2xl font-bold leading-none text-ivory">
            {rupees(value)}
          </span>
        ),
        title: scrapGst ? t("toReceiveBreakup") : receiveLabel,
        box: scrapRows || undefined,
      }}
      amount={value}
      placed={placed}
      leftLabel={t("leftToReceive")}
      nothingLeftLabel={t("nothingLeft")}
      cards={usesBank ? cardsApi : undefined}
    />
  );
}
