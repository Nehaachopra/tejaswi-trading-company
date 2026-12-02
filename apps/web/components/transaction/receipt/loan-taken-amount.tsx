"use client";

import { useTranslations } from "next-intl";

import { rupees } from "~/lib/format";
import { useOpenLoansOf } from "~/providers/dues";

import { TypedBanner } from "../shared/amount-banner";
import { Figure, LeftRow, PaymentStage as SharedStage } from "../shared/payment-stage";
import { useReceiptCards } from "./received-into";
import { useReceiptEntry } from "./state";

// the Amount stage of a loan received, laid out as a loan given's payment: Loan due with its arrow (what we'll owe them
// on their loans once this comes in; on the right the old due, this amount added, Loan due on chestnut), the amount
// typed, To receive (nothing taken off, so no arrow), then Left to receive with its slider and the cards. A bank's or
// NBFC's loan is a new lender's own: nothing owed before, and it comes into a bank account only
export function LoanTakenAmount() {
  const { editing, t, tc, amount, typeAmount, tried, value, into, from, bankLoan, gridPlaces } = useReceiptEntry();
  // an edit (History): what came in stays as saved, so no box, and To receive reads Received
  const receiveLabel = editing ? t("received") : t("toReceive");
  const tpick = useTranslations("transactions.picker");
  // "Old due", as a sale's and a purchase's breakup start
  const tsale = useTranslations("transactions.sale");
  // what's left on their open loans to us before this one (a new party or lender: nothing)
  const partyId = !bankLoan && from?.kind === "ledger" ? from.ledger.referenceId : null;
  const { loans } = useOpenLoansOf({ kind: "loanTaken", partyId: null }, partyId !== null);
  const before = partyId
    ? Math.round((loans ?? []).filter((d) => d.partyId === partyId).reduce((sum, d) => sum + d.left, 0) * 100) / 100
    : 0;
  const after = Math.round((before + value) * 100) / 100;
  // the cards, their meter outside them, once it's coming into a bank (no account kept: all cash, no cards)
  const cardsApi = { ...useReceiptCards(), meterOutside: true };
  // (an edit always shows them, all cash too: the places as saved)
  const usesBank = into === "bank" || into === "both" || editing;
  const placed = Math.round(gridPlaces.reduce((sum, p) => sum + p.amount, 0) * 100) / 100;

  return (
    <SharedStage
      idPrefix="loan-taken"
      breakup={null}
      // Loan due ›: what was due, this amount added, what we'll owe
      ownBreakup={
        <>
          <Figure label={tsale("oldDue")} amount={rupees(before)} />
          <Figure label={tc("q.amount")} amount={`+ ${rupees(value)}`} />
          <LeftRow label={tpick("loanDue")} amount={after} />
        </>
      }
      breakupLabel={tpick("loanDue")}
      leftSide={[{ key: "loanDue", label: tpick("loanDue"), amount: after }]}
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
      // To receive: the amount itself (nothing taken off), so no arrow
      second={{
        label: <span className="font-semibold">{receiveLabel}</span>,
        value: (
          <span className="tabular flex min-h-14 items-center justify-end break-all rounded-control bg-chestnut px-4 pt-1 font-heading text-2xl font-bold leading-none text-ivory">
            {rupees(value)}
          </span>
        ),
        title: receiveLabel,
      }}
      amount={value}
      placed={placed}
      leftLabel={t("leftToReceive")}
      nothingLeftLabel={t("nothingLeft")}
      cards={usesBank ? cardsApi : undefined}
    />
  );
}
