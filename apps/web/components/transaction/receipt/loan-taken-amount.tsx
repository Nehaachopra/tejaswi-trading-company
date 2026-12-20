"use client";

import { useTranslations } from "next-intl";

import { FixedBanner, TypedBanner } from "../shared/amount-banner";
import { LeftLine, PaymentStage as SharedStage, TOTAL_LINE } from "../shared/payment-stage";
import { useReceiptEntry } from "./state";

// the Amount stage of a loan received, laid out as a customer's receipt: Total loan due (what's left on their open loans
// to us besides this one; a new party's or a bank's or NBFC's loan: nothing), Want to receive (typed) and To receive
// under a line. An edit: Total loan due, Want to receive (never below what's been repaid on it), less the Originally
// received amount (it stays where it came in), then under a line what moves now: To receive, or To pay (paid back to
// them). Where it comes in (or goes out from) is the Source table beside it (receipt/source-stage.tsx)
export function LoanTakenAmount() {
  const { t, amount, typeAmount, tried, value, loanDueBefore: before, editing, loanRepaid, loanSaved, loanMove, payingBack } =
    useReceiptEntry();
  const ts = useTranslations("transactions.sale");
  const tp = useTranslations("transactions.purchase");
  // (an edit: below what's been repaid, the box in red)
  const below = value > 0 && value < loanRepaid;

  return (
    <SharedStage
      idPrefix="loan-taken"
      breakupLabel=""
      breakup={null}
      amount={value}
      placed={0}
      leftLabel=""
      nothingLeftLabel=""
      amountBox={
        <div className="flex flex-col gap-2.5">
          {/* their loans to us besides this one */}
          <LeftLine item={{ key: "loanDue", label: t("totalLoanDue"), amount: before }} />
          {/* Want to receive: typed */}
          <TypedBanner
            plain
            id="amount-field"
            label={ts("wantToReceive")}
            value={amount}
            onChange={typeAmount}
            invalid={(tried && value === 0) || below}
            required
          />
          {/* an edit: what came in originally taken off */}
          {editing && <LeftLine item={{ key: "original", label: t("originallyReceived"), amount: loanSaved, minus: true }} />}
          {/* To receive (an edit: what comes in now, or To pay what goes back), under a line */}
          <div className={TOTAL_LINE}>
            <FixedBanner
              label={payingBack ? tp("toPayAmount") : ts("toReceiveOnly")}
              amount={editing ? Math.abs(loanMove) : value}
            />
          </div>
        </div>
      }
    />
  );
}
