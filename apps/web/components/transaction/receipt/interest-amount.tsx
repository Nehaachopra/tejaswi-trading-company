"use client";

import { useTranslations } from "next-intl";
import { type ReactNode } from "react";

import { Note } from "~/components/ui/note";
import { Switch } from "~/components/ui/switch";
import { rupees } from "~/lib/format";

import { TypedBanner } from "../shared/amount-banner";
import { Figure, LeftRow, PaymentStage as SharedStage } from "../shared/payment-stage";
import { useReceiptCards } from "./received-into";
import { useReceiptEntry } from "./state";

// interest received's Amount stage, laid out as interest paid's payment. On the left: Interest / month with its arrow
// (how it's worked out: what's left on the loan at its rate a year), Months typed, To receive with its arrow (Interest /
// month times the months, the TDS they deducted with its switch, To receive). A loan with no rate: the interest typed,
// then To receive. Then Left to receive with its slider and the cards
export function InterestReceivedAmount() {
  const {
    t,
    tc,
    tpf,
    tried,
    value,
    total,
    loan,
    amount,
    typeAmount,
    interestCalc,
    interestMonths,
    setInterestMonths,
    interestTyped,
    setInterestTyped,
    tdsCan,
    tdsOnIt,
    setTdsOnIt,
    tdsValue,
    tdsAmount,
    tdsLabel,
    into,
    gridPlaces,
    editing,
  } = useReceiptEntry();
  // an edit (History): what came in stays as saved, so no box, and To receive reads Received
  const receiveLabel = editing ? t("received") : t("toReceive");
  const tl = useTranslations("transactions.loan");
  // the cards, their meter outside them, once it's coming into a bank (no account kept: all cash, no cards)
  const cardsApi = { ...useReceiptCards(), meterOutside: true };
  // (an edit always shows them, all cash too: the places as saved)
  const usesBank = into === "bank" || into === "both" || editing;
  const placed = Math.round(gridPlaces.reduce((sum, p) => sum + p.amount, 0) * 100) / 100;

  // Interest / month: what's left on the loan at its rate a year, a twelfth of it
  const rate = loan?.interestRate ?? 0;
  const left = loan?.left ?? 0;
  const monthly = Math.round((left * rate) / 12) / 100;
  const calcRows = (
    <>
      <Figure label={tpf("loanLeft")} amount={rupees(left)} />
      <Figure label={tl("rate")} amount={`${rate}%`} />
      <LeftRow label={tpf("interestMonthly")} amount={monthly} />
    </>
  );

  // Months (a loan with a rate), or the interest itself (one without), typed
  const box = (arrow: ReactNode) =>
    interestCalc ? (
      <TypedBanner
        slot={arrow}
        id="months-field"
        label={tpf("months")}
        value={interestTyped !== null ? "" : interestMonths}
        onChange={(v) => {
          setInterestTyped(null);
          setInterestMonths(v !== "" && Number(v) < 1 ? "1" : v);
        }}
        max={120}
        invalid={tried && value === 0}
        rupee={false}
        decimals={0}
        maxDigits={3}
        placeholder="--"
      />
    ) : (
      <TypedBanner
        slot={arrow}
        id="amount-field"
        label={tpf("interestDue")}
        value={amount}
        onChange={typeAmount}
        invalid={tried && value === 0}
      />
    );

  // To receive's breakup: (with a rate) Interest / month times the months, the interest they come to; the TDS they
  // deducted (its switch and the law's rate in the row), To receive on chestnut; the TDS's note once it's on
  const receiveRows = (
    <>
      {interestCalc && (
        <>
          <Figure label={tpf("interestMonthly")} amount={rupees(monthly)} />
          <Figure label={tpf("months")} amount={`× ${interestMonths || "0"}`} />
        </>
      )}
      <Figure label={tpf("interestDue")} amount={rupees(total)} strong={interestCalc} />
      {tdsCan && (
        <Figure
          label={
            <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span id={tdsLabel}>{tc("sum.tds")}</span>
              {!editing && <Switch small on={tdsOnIt} onFlip={setTdsOnIt} labelledBy={tdsLabel} />}
              {tdsOnIt && <span className="tabular text-xs font-semibold">{tdsValue}%</span>}
            </span>
          }
          amount={`− ${rupees(tdsAmount)}`}
        />
      )}
      <LeftRow label={receiveLabel} amount={value} />
      {tdsOnIt && tdsAmount > 0 && <Note className="text-chestnut/70">{t("tdsNote194A")}</Note>}
    </>
  );

  return (
    <SharedStage
      idPrefix="interest-receipt"
      breakup={null}
      // Interest / month ›, first, opening how it's worked out (a loan with a rate)
      ownBreakup={interestCalc ? calcRows : undefined}
      breakupLabel={tpf("interestMonthly")}
      leftSide={interestCalc ? [{ key: "monthly", label: tpf("interestMonthly"), amount: monthly }] : []}
      amountBox={editing ? null : box}
      headings
      // To receive and its breakup, once there's an amount
      second={
        value > 0
          ? {
              label: <span className="font-semibold">{receiveLabel}</span>,
              value: (
                <span className="tabular flex min-h-14 items-center justify-end break-all rounded-control bg-chestnut px-4 pt-1 font-heading text-2xl font-bold leading-none text-ivory">
                  {rupees(value)}
                </span>
              ),
              title: t("toReceiveBreakup"),
              box: receiveRows,
            }
          : undefined
      }
      amount={value}
      placed={placed}
      leftLabel={t("leftToReceive")}
      nothingLeftLabel={t("nothingLeft")}
      cards={usesBank ? cardsApi : undefined}
    />
  );
}
