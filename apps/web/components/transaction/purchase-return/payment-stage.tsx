"use client";

import { useTranslations } from "next-intl";

import { rupees } from "~/lib/format";

import { FixedBanner } from "../shared/amount-banner";
import { DueStage } from "../shared/due-stage";
import { Figure, PaymentStage as SharedStage } from "../shared/payment-stage";
import { useReturnEntry } from "./state";

// a purchase return's payment stage. In cash, on the shared one as money coming in (the supplier pays it back): To
// receive (the refund, fixed); where it comes into is Source, beside it. On
// credit: the due stage, what we owe the supplier less the refund (an advance with them when it's more)
export function PaymentStage() {
  const e = useReturnEntry();
  const ts = useTranslations("transactions.sale");

  if (!e.cashRefund)
    return (
      <DueStage
        bill={null}
        oldDue={e.oldDue}
        // (the whole return: replaced items' part stays on their account too)
        paid={{ label: e.t("returnAmount"), amount: e.total }}
        due={e.owedAfter}
        after={
          e.advanceAfter > 0 && <Figure label={ts("advanceLeft")} amount={rupees(e.advanceAfter)} />
        }
        tried={e.tried}
      />
    );

  return (
    <SharedStage
      idPrefix="purchase-return"
      breakup={null}
      breakupLabel=""
      amount={e.payBack}
      placed={0}
      leftLabel=""
      nothingLeftLabel=""
      amountBox={<FixedBanner label={e.t("toReceive")} amount={e.payBack} />}
    />
  );
}
