"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { FieldMessage } from "~/components/ui/field-message";
import { rupees } from "~/lib/format";

import { FixedBanner, TypedBanner } from "../shared/amount-banner";
import { LeftLine, PaymentStage as SharedStage, TOTAL_LINE } from "../shared/payment-stage";
import { useReceiptEntry } from "./state";

// the Amount stage of a loan repaid to us, laid out as a loan received's: Total loan due (all the borrower owes on
// their open loans, which it settles oldest first), Want to receive (typed, never more than that: cut there, with a line
// saying so) and To receive under a line. An edit: what came in stays as saved, so no box, and it reads Received. Where
// it comes in is the Source table beside it (receipt/source-stage.tsx)
export function LoanReturnedAmount() {
  const { t, tc, amount, typeAmount, tried, value, borrowerDue, loanOver, editing } = useReceiptEntry();
  const ts = useTranslations("transactions.sale");
  // typed past what they owe: cut there, and said why (gone once the amount changes again)
  const [capped, setCapped] = useState(false);

  return (
    <SharedStage
      idPrefix="loan-returned"
      breakupLabel=""
      breakup={null}
      amount={value}
      placed={0}
      leftLabel=""
      nothingLeftLabel=""
      amountBox={
        <div className="flex flex-col gap-2.5">
          {/* all they owe on their open loans */}
          <LeftLine item={{ key: "loanDue", label: t("totalLoanDue"), amount: borrowerDue }} />
          {/* Want to receive: typed, cut at what they owe (an edit: as saved, no box) */}
          {!editing && (
            <>
              <TypedBanner
                plain
                id="amount-field"
                label={ts("wantToReceive")}
                value={amount}
                onChange={(v) => {
                  setCapped(false);
                  typeAmount(v);
                }}
                max={borrowerDue}
                onCapped={() => setCapped(true)}
                invalid={loanOver || (tried && value === 0)}
                required
              />
              {(loanOver || capped) && (
                <FieldMessage className="mt-0 text-right">{tc("problems.loanLeft", { left: rupees(borrowerDue) })}</FieldMessage>
              )}
            </>
          )}
          {/* To receive (an edit: Received), under a line */}
          <div className={TOTAL_LINE}>
            <FixedBanner label={editing ? t("received") : ts("toReceiveOnly")} amount={value} />
          </div>
        </div>
      }
    />
  );
}
