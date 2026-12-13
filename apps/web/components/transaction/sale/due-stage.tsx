"use client";

import { useTranslations } from "next-intl";

import { DueStage as SharedStage } from "../shared/due-stage";
import { useSaleEntry } from "./state";

// a credit sale's due stage, on the shared one, its lines as the cash stage's: the old due or the advance their account
// had (₹0 too), Bill due, then Total and the credit period. An advance isn't set off on credit: the whole bill is due
// and the advance stays theirs
export function DueStage() {
  const { t, total, oldDue, dueNow, accountBefore, creditDays, setCreditDays, tried } = useSaleEntry();
  const tr = useTranslations("transactions.receipt.form");
  return (
    <SharedStage
      before={{
        label: accountBefore.kind === "advance" ? tr("advancePart") : t("oldDue"),
        amount: accountBefore.unknown ? null : accountBefore.amount,
      }}
      bill={total}
      billLabel={t("billDue")}
      oldDue={oldDue}
      due={dueNow}
      dueLabel={t("edit.total")}
      days={creditDays}
      setDays={setCreditDays}
      tried={tried}
    />
  );
}
