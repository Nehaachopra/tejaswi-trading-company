"use client";

import { useState } from "react";

import { FieldMessage } from "~/components/ui/field-message";
import { rupees } from "~/lib/format";

import { TypedBanner } from "../shared/amount-banner";
import { Figure, LeftRow, PaymentStage as SharedStage } from "../shared/payment-stage";
import { useReceiptCards } from "./received-into";
import { useReceiptEntry } from "./state";

// the Amount stage of a loan repaid to us, laid out as a loan repaid's payment: Due left with its arrow (what's left on
// the loan once this comes in; on the right the due, Repaid taken off, Due left on chestnut), the amount typed (cut at
// what's left, with a line saying so), To receive (nothing taken off, so no arrow), then Left to receive with its
// slider and the cards
export function LoanReturnedAmount() {
  const { editing, t, tc, amount, typeAmount, tried, value, into, loan, loanOver, gridPlaces } = useReceiptEntry();
  // an edit (History): what came in stays as saved, so no box, and To receive reads Received
  const receiveLabel = editing ? t("received") : t("toReceive");
  const due = loan?.left ?? 0;
  // typed past what's left: cut there, and said why (gone once the amount changes again)
  const [capped, setCapped] = useState(false);
  const left = Math.max(0, Math.round((due - value) * 100) / 100);
  // the cards, their meter outside them, once it's coming into a bank (no account kept: all cash, no cards)
  const cardsApi = { ...useReceiptCards(), meterOutside: true };
  // (an edit always shows them, all cash too: the places as saved)
  const usesBank = into === "bank" || into === "both" || editing;
  const placed = Math.round(gridPlaces.reduce((sum, p) => sum + p.amount, 0) * 100) / 100;

  return (
    <SharedStage
      idPrefix="loan-returned"
      breakup={null}
      // Due left ›: the loan's due, Repaid taken off, what's left
      ownBreakup={
        <>
          <Figure label={t("due")} amount={rupees(due)} />
          <Figure label={t("repaid")} amount={`− ${rupees(value)}`} />
          <LeftRow label={t("dueLeft")} amount={left} />
        </>
      }
      breakupLabel={t("dueBreakup")}
      leftSide={[{ key: "left", label: t("dueLeft"), amount: left }]}
      // the amount, typed (or said into its mic), never more than is left on the loan: cut there, with a line
      amountBox={editing ? null : (arrow) => (
        <>
          <TypedBanner
            slot={arrow}
            id="amount-field"
            label={tc("q.amount")}
            value={amount}
            onChange={(v) => {
              setCapped(false);
              typeAmount(v);
            }}
            max={loan ? loan.left : undefined}
            onCapped={() => setCapped(true)}
            invalid={loanOver || (tried && value === 0)}
          />
          {(loanOver || capped) && (
            <FieldMessage className="ml-auto mr-12 mt-0 w-[55%]">
              {tc("problems.loanLeft", { left: rupees(due) })}
            </FieldMessage>
          )}
        </>
      )}
      headings
      // To receive: the amount itself (nothing taken off), so no arrow
      second={
        value > 0
          ? {
              label: <span className="font-semibold">{receiveLabel}</span>,
              value: (
                <span className="tabular flex min-h-14 items-center justify-end break-all rounded-control bg-chestnut px-4 pt-1 font-heading text-2xl font-bold leading-none text-ivory">
                  {rupees(value)}
                </span>
              ),
              title: receiveLabel,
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
