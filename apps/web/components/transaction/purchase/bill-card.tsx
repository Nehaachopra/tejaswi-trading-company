"use client";

import { DateInput } from "~/components/ui/date-input";
import { RequiredMark } from "~/components/ui/required-mark";
import { cn } from "~/lib/utils";

import { earliestDay, fieldRow, input } from "../shared/form-basics";
import { BillAttach } from "./bill-attach";
import { BILL_NUMBER_MAX, billNumberFine, usePurchaseEntry } from "./state";

// the Bill card: the supplier's bill on top (a photo or PDF, optional, can be attached later), then its number (optional:
// goods may come before the bill; capital letters, digits, / and - only, as GST allows) and its date (which dates the purchase; staff a week back at most) side
// by side, each a row: label left, box right
export function BillCard() {
  const {
    t,
    tc,
    isAdmin,
    billNumber,
    setBillNumber,
    billDay,
    setBillDay,
    billUrl,
    setBillUrl,
    setBillBusy,
    tried,
    today,
  } = usePurchaseEntry();
  const numberBad = tried && !billNumberFine(billNumber);
  const dayBad = tried && billDay === "";
  return (
    <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
      {/* the bill on top, in the left column (the right one empty) */}
      <div className={cn(fieldRow, "sm:col-start-1")}>
        <span>{t("billPhoto")}</span>
        <BillAttach value={billUrl} onChange={setBillUrl} onBusy={setBillBusy} />
      </div>
      {/* then its number and date, side by side */}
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
          min={earliestDay(isAdmin)}
          max={today}
          // a day outside what can be picked is left as it was
          onChange={(d) =>
            setBillDay(d !== "" && (d > today || d < (earliestDay(isAdmin) ?? "")) ? billDay : d)
          }
          calendarLabel={tc("q.date")}
          aria-invalid={dayBad || undefined}
          className={input(dayBad)}
        />
      </div>
    </div>
  );
}
