"use client";

import { cn } from "~/lib/utils";

import { fieldRow, input } from "../shared/form-basics";
import { BillAttach } from "./bill-attach";
import { BILL_NUMBER_MAX, billNumberFine, usePurchaseEntry } from "./state";

// the Bill card: the supplier's bill on top (a photo or PDF, optional, can be attached later), then its number (optional:
// goods may come before the bill; capital letters, digits, / and - only, as GST allows), each a row: label left, box
// right. The bill's date is the purchase's, asked on Details as a sale's
export function BillCard() {
  const { t, billNumber, setBillNumber, billUrl, setBillUrl, setBillBusy, tried } =
    usePurchaseEntry();
  const numberBad = tried && !billNumberFine(billNumber);
  return (
    <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
      {/* the bill on top, in the left column (the right one empty) */}
      <div className={cn(fieldRow, "sm:col-start-1")}>
        <span>{t("billPhoto")}</span>
        <BillAttach value={billUrl} onChange={setBillUrl} onBusy={setBillBusy} />
      </div>
      {/* then its number */}
      <label className={cn(fieldRow, "sm:col-start-1")}>
        {/* (optional: goods may come before the bill, given later by editing the purchase) */}
        <span>{t("billNumberOptional")}</span>
        <input
          value={billNumber}
          maxLength={BILL_NUMBER_MAX}
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          onChange={(e) =>
            setBillNumber(
              e.target.value
                .toUpperCase()
                .replace(/[^A-Z0-9/-]/g, "")
                .slice(0, BILL_NUMBER_MAX),
            )
          }
          aria-invalid={numberBad || undefined}
          className={cn(input(numberBad), "tabular uppercase")}
        />
      </label>
    </div>
  );
}
