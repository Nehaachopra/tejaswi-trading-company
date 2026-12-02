"use client";

import { type ReactNode } from "react";

import { Note } from "~/components/ui/note";
import { Switch } from "~/components/ui/switch";
import { rupees } from "~/lib/format";

import { TypedBanner } from "../shared/amount-banner";
import { Figure, LeftRow, PaymentStage as SharedStage } from "../shared/payment-stage";
import { useReceiptCards } from "./received-into";
import { useReceiptEntry } from "./state";

// the Amount stage of a receipt from a customer, laid out as a payment's against a due. On the left: Due left (or
// Advance left) with its arrow, Receive typed, To receive with its own arrow. On the right each arrow's breakup: the
// Due breakup (Due, Received, what's left) and the To receive breakup (Receive, the TDS they deducted with its switch,
// To receive). Then Left to receive and the cards for where it came in
export function CustomerAmount() {
  const {
    t,
    tc,
    amount,
    typeAmount,
    tried,
    value,
    total,
    into,
    owes,
    heldAdvance,
    advance,
    fromCustomer,
    tdsCan,
    tdsOnIt,
    setTdsOnIt,
    tdsValue,
    tdsAmount,
    tdsLabel,
    gridPlaces,
    editing,
  } = useReceiptEntry();
  // an edit (History): what came in stays as saved, so no box, and To receive reads Received
  const receiveLabel = editing ? t("received") : t("toReceive");
  // the cards, their meter outside them: Left to receive and its slider under To receive, pinned while the cards
  // scroll; only once it's coming into a bank (no account kept: all cash, no cards)
  const cardsApi = { ...useReceiptCards(), meterOutside: true };
  // (an edit always shows them, all cash too: the places as saved)
  const usesBank = into === "bank" || into === "both" || editing;
  const placed = Math.round(gridPlaces.reduce((sum, p) => sum + p.amount, 0) * 100) / 100;

  // what's left once it's received (TDS counting): the due they still owe, or (nothing owed) the advance with us
  const dueLeft = Math.max(0, Math.round((owes - total) * 100) / 100);
  const advanceLeft = Math.round((heldAdvance + advance) * 100) / 100;
  const onAdvance = dueLeft === 0 && advanceLeft > 0;
  const left = {
    label: onAdvance ? t("advanceLeft") : t("dueLeft"),
    amount: onAdvance ? advanceLeft : dueLeft,
  };

  // Receive: typed (or said into its mic), before any TDS
  const receiveRow = (arrow: ReactNode) => (
    <TypedBanner
      slot={arrow}
      id="amount-field"
      label={tc("q.amount")}
      value={amount}
      onChange={typeAmount}
      invalid={tried && value === 0}
    />
  );

  // the Due breakup: what they owed (or the advance with us), Received taken off, what's left on chestnut
  const dueRows = (
    <>
      {heldAdvance > 0 ? (
        <Figure label={t("advancePart")} amount={rupees(heldAdvance)} />
      ) : (
        <Figure label={t("due")} amount={rupees(owes)} />
      )}
      <Figure
        label={t("received")}
        amount={heldAdvance > 0 ? `+ ${rupees(total)}` : `− ${rupees(total)}`}
      />
      <LeftRow label={left.label} amount={left.amount} />
    </>
  );

  // the To receive breakup: Receive, the TDS they deducted (its switch and the law's rate in the row), To receive on
  // chestnut; the TDS's note once it's on
  const receiveRows = (
    <>
      <Figure label={t("receive")} amount={rupees(total)} />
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
      {tdsOnIt && tdsAmount > 0 && <Note className="text-chestnut/70">{t("tdsNote194Q")}</Note>}
    </>
  );

  return (
    <SharedStage
      idPrefix="customer-receipt"
      breakup={null}
      // (staff see no balances: no Due left and no Due breakup)
      ownBreakup={fromCustomer ? dueRows : undefined}
      breakupLabel={t("dueBreakup")}
      leftSide={fromCustomer ? [{ key: "left", ...left }] : []}
      amountBox={editing ? null : receiveRow}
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
