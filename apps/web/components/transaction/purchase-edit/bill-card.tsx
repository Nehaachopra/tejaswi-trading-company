"use client";

import { RequiredMark } from "~/components/ui/required-mark";
import { cn } from "~/lib/utils";

import { BillAttach } from "../purchase/bill-attach";
import { BILL_NUMBER_MAX } from "../purchase/state";
import { fieldRow, input } from "../shared/form-basics";
import { usePurchaseEdit } from "./state";

// an edit's Bill card, as a purchase's: the supplier's bill on top (Take photo / Upload, its preview once attached); one
// saved with the purchase shows as Original bill (its preview, opening it, no bin), with Updated bill under it: Take
// photo / Upload, then its preview, whose bin goes back to the original. Then its number (capital letters, digits, / and
// - only), each a row: label left, box right.
// An updated bill has its own number: the box is emptied when one is added (and needed then), and gets the original's
// back when it's taken off. The date is on Details
export function BillCard() {
  const {
    t,
    te,
    purchase,
    billNumber,
    setBillNumber,
    billNumberNeeded,
    billNumberRight,
    billUrl,
    changeBill,
    setBillBusy,
    tried,
  } = usePurchaseEdit();
  const numberBad = tried && !billNumberRight;
  const original = purchase.invoiceUrl;
  return (
    <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
      {/* the bill on top, in the left column (the right one empty) */}
      {original && (
        <div className={cn(fieldRow, "sm:col-start-1")}>
          <span>{te("originalBill")}</span>
          <BillAttach
            value={original}
            onChange={() => undefined}
            onBusy={() => undefined}
            removable={false}
          />
        </div>
      )}
      <div className={cn(fieldRow, "sm:col-start-1")}>
        <span>{original ? te("updatedBill") : t("billPhoto")}</span>
        <BillAttach
          value={billUrl === original ? null : billUrl}
          onChange={changeBill}
          onBusy={setBillBusy}
        />
      </div>
      <label className={cn(fieldRow, "sm:col-start-1")}>
        {/* (optional: a purchase saved before its bill came gets the number here) */}
        <span>
          {t(billNumberNeeded ? "billNumber" : "billNumberOptional")}
          {billNumberNeeded && <RequiredMark />}
        </span>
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
