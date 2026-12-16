"use client";

import { DateInput } from "~/components/ui/date-input";
import { RequiredMark } from "~/components/ui/required-mark";
import { cn } from "~/lib/utils";

import { BillAttach } from "../purchase/bill-attach";
import { BILL_NUMBER_MAX, billNumberFine } from "../purchase/state";
import { fieldRow, input } from "../shared/form-basics";
import { usePurchaseEdit } from "./state";

// an edit's Bill card, as a purchase's: the supplier's bill on top (its preview when attached, opening it, with a bin;
// or Take photo / Upload), then its number (capital letters, digits, / and - only) and its date (within the purchase's
// own month, never after today) side by side, each a row: label left, box right
export function BillCard() {
  const {
    t,
    tc,
    billNumber,
    setBillNumber,
    billDay,
    setBillDay,
    billUrl,
    setBillUrl,
    setBillBusy,
    dayMin,
    dayMax,
    tried,
  } = usePurchaseEdit();
  const numberBad = tried && !billNumberFine(billNumber);
  const dayBad = tried && billDay === "";
  return (
    <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
      {/* the bill on top, in the left column (the right one empty) */}
      <div className={cn(fieldRow, "sm:col-start-1")}>
        <span>{t("billPhoto")}</span>
        <BillAttach value={billUrl} onChange={setBillUrl} onBusy={setBillBusy} />
      </div>
      <label className={cn(fieldRow, "sm:col-start-1")}>
        {/* (optional: a purchase saved before its bill came gets the number here) */}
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
      {/* on the app's calendar, which opens under it (not a label: a tap between two days would close it) */}
      <div className={fieldRow}>
        <span>
          {t("billDate")}
          <RequiredMark />
        </span>
        <DateInput
          calendar
          calendarBeside
          calendarInFlow
          value={billDay}
          min={dayMin}
          max={dayMax}
          // a day outside what can be picked is left as it was
          onChange={(d) => setBillDay(d !== "" && (d > dayMax || d < dayMin) ? billDay : d)}
          calendarLabel={tc("q.date")}
          aria-invalid={dayBad || undefined}
          className={input(dayBad)}
        />
      </div>
    </div>
  );
}
