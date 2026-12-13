"use client";

import { useTranslations } from "next-intl";

import { CreditDays } from "../shared/due-stage";
import { Line } from "../shared/payment-stage";
import { BillRows } from "./bill-rows";
import { useSaleEntry } from "./state";

// a credit sale's payment stage: the same rows as the cash one's, then the credit period where that one has To receive.
// An advance isn't set off on credit: the whole bill is due and the advance stays theirs
export function DueStage() {
  const { creditDays, setCreditDays, tried } = useSaleEntry();
  const t = useTranslations("transactions.purchase");
  return (
    <div className="flex min-w-0 flex-col gap-2.5 sm:w-[calc(50%-1.5rem)]">
      <BillRows />
      <Line
        label={
          <label htmlFor="credit-days" className="font-semibold">
            {t("creditPeriod")}
          </label>
        }
        value={<CreditDays days={creditDays} setDays={setCreditDays} tried={tried} />}
      />
    </div>
  );
}
