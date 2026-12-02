"use client";

import { rupees } from "~/lib/format";
import { usePickableLedgers } from "~/providers/accounts";

import { TypedBanner } from "../shared/amount-banner";
import { Figure, LeftRow, PaymentStage as SharedStage } from "../shared/payment-stage";
import { useReceiptCards } from "./received-into";
import { useReceiptEntry } from "./state";

// capital introduced's Amount stage, laid out as a loan received's: Capital with its arrow (what the capital comes to
// once this is in; on the right the old capital, this amount added, Capital on chestnut), the amount typed, To receive
// (nothing taken off, so no arrow), then Left to receive with its slider and the cards. Staff see no balances, so no
// Capital row for them
export function CapitalAmount() {
  const { editing, t, tc, amount, typeAmount, tried, value, into, gridPlaces, isAdmin } = useReceiptEntry();
  // an edit (History): what came in stays as saved, so no box, and To receive reads Received
  const receiveLabel = editing ? t("received") : t("toReceive");
  // the Capital ledger as it stands today (credit: capital put in; debit: taken out past it)
  const { ledgers } = usePickableLedgers({ purpose: "receipt", receiptKind: "capital" }, isAdmin);
  const balance = ledgers[0]?.balance?.today ?? null;
  const before = balance === null ? 0 : balance.side === "credit" ? balance.amount : -balance.amount;
  const after = Math.round((before + value) * 100) / 100;
  const showCapital = isAdmin && balance !== null;
  // the cards, their meter outside them, once it's coming into a bank (no account kept: all cash, no cards)
  const cardsApi = { ...useReceiptCards(), meterOutside: true };
  // (an edit always shows them, all cash too: the places as saved)
  const usesBank = into === "bank" || into === "both" || editing;
  const placed = Math.round(gridPlaces.reduce((sum, p) => sum + p.amount, 0) * 100) / 100;

  return (
    <SharedStage
      idPrefix="capital"
      breakup={null}
      // Capital ›: the old capital, this amount added, what it comes to
      ownBreakup={
        showCapital ? (
          <>
            <Figure label={t("oldCapital")} amount={rupees(before)} />
            <Figure label={tc("q.amount")} amount={`+ ${rupees(value)}`} />
            <LeftRow label={t("capitalNow")} amount={after} />
          </>
        ) : undefined
      }
      breakupLabel={t("capitalNow")}
      leftSide={showCapital ? [{ key: "capital", label: t("capitalNow"), amount: after }] : []}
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
