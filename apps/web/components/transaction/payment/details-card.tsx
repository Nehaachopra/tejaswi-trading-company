"use client";

import { DateInput } from "~/components/ui/date-input";
import { FieldMessage } from "~/components/ui/field-message";
import { MicButton } from "~/components/ui/mic-button";
import { RequiredMark } from "~/components/ui/required-mark";
import { Spinner } from "~/components/ui/icons/spinner";
import { rupees } from "~/lib/format";
import { cn } from "~/lib/utils";
import { useTranslations } from "next-intl";
import { fieldRow } from "../shared/form-basics";
import { REFERENCE_MAX, REMARKS_MAX, input } from "./shared";
import { usePaymentEntry } from "./state";

// the cash part's bill or voucher number and the remarks, a row each (the name on the left, the box on the right with
// its mic beside it; side by side on a wider screen); each bank account's UTR or cheque number is asked in its own card
// on the Amount card. The day and Save follow, last
export function DetailsCard() {
  const { tc, remarks, setRemarks, into, cashRef, setCashRef } = usePaymentEntry();
  const tp = useTranslations("transactions.payment.form");
  // a reference: capitals, digits, / and - only
  const asRef = (v: string) =>
    v
      .replace(/[^0-9a-z/-]/gi, "")
      .toUpperCase()
      .slice(0, REFERENCE_MAX);
  return (
    <div className="grid items-start gap-x-6 gap-y-3 sm:grid-cols-2">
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
      <label className={fieldRow}>
        <span>{tc("q.remarks")}</span>
        <span className="flex min-w-0 items-center gap-2">
          <input
            value={remarks}
            maxLength={REMARKS_MAX}
            placeholder={tc("hints.remarks")}
            onChange={(e) => setRemarks(e.target.value)}
            className={cn(input(false), "min-w-0 flex-1")}
          />
          <MicButton
            onText={(said) => setRemarks((v) => (v.trim() ? `${v.trim()} ${said}` : said).slice(0, REMARKS_MAX))}
          />
        </span>
      </label>
    </div>
  );
}

// the day (picked on the app's calendar), then Save with the amount on it, and why a save failed. An edit (History)
// keeps the day in its own month and saves its changes
export function SaveBlock() {
  const { tc, tp, creating, day, setDay, dayMin, dayMax, editing, saveError, tried, total, saving, save } =
    usePaymentEntry();
  const te = useTranslations("history.payment.edit");
  return (
    <>
      {/* the day, a row as the boxes above (half the width on a wider screen), its calendar beside it */}
      <div className="mb-3 grid gap-x-6 sm:grid-cols-2">
        <label className={fieldRow}>
          <span>
            {tc("q.date")}
            <RequiredMark />
          </span>
          <DateInput
            value={day}
            min={dayMin || undefined}
            max={dayMax}
            calendar
            calendarBeside
            // a day typed outside what the picker offers is left as it was
            onChange={(d) => setDay(d !== "" && (d > dayMax || d < dayMin) ? day : d)}
            calendarLabel={tc("q.date")}
            aria-invalid={(tried && day === "") || undefined}
            className={input(day === "")}
          />
        </label>
      </div>
      <button
        type="button"
        data-recheck

        onClick={() => void save()}
        disabled={saving || creating}
        aria-busy={saving || creating}
        className="flex min-h-14 w-full items-center justify-center gap-2 rounded-control bg-chestnut font-heading text-lg font-bold text-ivory shadow-md transition-colors hover:bg-chestnut/90 aria-busy:opacity-80"
      >
        {/* the total, as the summary shows it (with any TDS and reverse-charge GST) */}
        {saving || creating ? (
          <>
            <Spinner className="size-5" />
            <span>{editing ? te("saving") : tp("saving")}</span>
          </>
        ) : (
          <>
            <span>{editing ? te("save") : tp("save")}</span>
            <span className="tabular">{rupees(total)}</span>
          </>
        )}
      </button>
      {saveError && <FieldMessage className="mt-0">{saveError}</FieldMessage>}
    </>
  );
}
