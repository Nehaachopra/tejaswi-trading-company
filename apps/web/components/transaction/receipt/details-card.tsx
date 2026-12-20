"use client";

import { useTranslations } from "next-intl";

import { DateInput } from "~/components/ui/date-input";
import { FieldMessage } from "~/components/ui/field-message";
import { MicButton } from "~/components/ui/mic-button";
import { RequiredMark } from "~/components/ui/required-mark";
import { Spinner } from "~/components/ui/icons/spinner";
import { rupees } from "~/lib/format";
import { cn } from "~/lib/utils";

import { fieldRow } from "../shared/form-basics";
import { input, REFERENCE_MAX } from "./shared";
import { useReceiptEntry } from "./state";
import { RemarksRow } from "../shared/remarks-row";

// the cash part's bill or voucher number and the remarks, a row each (the name on the left, the box on the right with
// its mic beside it; side by side on a wider screen); each bank account's UTR or cheque number is asked in its own card
// on the Amount card. The day and Save follow, last
export function DetailsCard() {
  const { into, cashRef, setCashRef, remarks, setRemarks, bankLoan } = useReceiptEntry();
  const tp = useTranslations("transactions.payment.form");
  // a reference: capitals, digits, / and - only
  const asRef = (v: string) =>
    v
      .replace(/[^0-9a-z/-]/gi, "")
      .toUpperCase()
      .slice(0, REFERENCE_MAX);
  return (
    <div className="grid items-start gap-x-6 gap-y-3 sm:grid-cols-2">
      {/* a bank's or NBFC's loan: the day first, then the cash reference (when cash is used) and Remarks */}
      {bankLoan && <DayRow />}
      {/* the cash part: any bill or voucher number */}
      {(into === "cash" || into === "both") && (
        <label className={fieldRow}>
          <span>{tp("refCash")}</span>
          <span className="flex min-w-0 items-center gap-2">
            <input
              value={cashRef}
              maxLength={REFERENCE_MAX}
              autoCapitalize="characters"
              placeholder={tp("refCashHint")}
              onChange={(e) => setCashRef(asRef(e.target.value))}
              className={cn(input(false), "tabular min-w-0 flex-1")}
            />
            <MicButton throughPauses onText={(said) => setCashRef(asRef(said))} />
          </span>
        </label>
      )}
      <RemarksRow value={remarks} onChange={setRemarks} />
    </div>
  );
}

// the day, on the app's calendar
function DayRow() {
  const { tc, day, setDay, dayMin, dayMax, tried } = useReceiptEntry();
  return (
    <label className={fieldRow}>
      <span>
        {tc("q.date")}
        <RequiredMark />
      </span>
      <DateInput
        calendar
        calendarBeside
        value={day}
        min={dayMin}
        max={dayMax}
        // a day typed outside what the picker offers is left as it was
        onChange={(d) => setDay(d !== "" && (d > dayMax || d < dayMin) ? day : d)}
        calendarLabel={tc("q.date")}
        aria-invalid={(tried && day === "") || undefined}
        className={input(day === "")}
      />
    </label>
  );
}

// the day, then Save with the total on it, and why a save failed
export function SaveBlock() {
  const { t, tr, editing, total, saving, creating, save, saveError, bankLoan } = useReceiptEntry();
  const te = useTranslations("history.receipt.edit");
  const busy = saving || creating;
  return (
    <>
      {/* the day, a row as the boxes above (half the width on a wider screen); a bank's or NBFC's loan has it above,
          beside Remarks */}
      {!bankLoan && (
        <div className="mb-3 grid gap-x-6 sm:grid-cols-2">
          <DayRow />
        </div>
      )}
      <button
        type="button"
        data-recheck

        onClick={() => void save()}
        disabled={busy}
        aria-busy={busy}
        className="flex min-h-14 w-full items-center justify-center gap-2 rounded-control bg-chestnut font-heading text-lg font-bold text-ivory shadow-md transition-colors hover:bg-chestnut/90 aria-busy:opacity-80"
      >
        {busy ? (
          <>
            <Spinner className="size-5" />
            <span>{editing ? te("saving") : t("saving")}</span>
          </>
        ) : (
          <>
            <span>{editing ? te("save") : tr("save")}</span>
            <span className="tabular">{rupees(total)}</span>
          </>
        )}
      </button>
      {saveError && <FieldMessage className="mt-0">{saveError}</FieldMessage>}
    </>
  );
}
