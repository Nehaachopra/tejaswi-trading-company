"use client";

import { CreditDays } from "../shared/due-stage";
import { Line } from "../shared/payment-stage";
import { BillRows } from "./bill-rows";
import { usePurchaseEntry } from "./state";

// a credit purchase's payment stage, as a credit sale's: the same rows as the cash one's, then the credit period. An
// advance isn't set off on credit: the whole bill is due and the advance stays with them
export function DueStage() {
  const { t, creditDays, setCreditDays, tried } = usePurchaseEntry();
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
