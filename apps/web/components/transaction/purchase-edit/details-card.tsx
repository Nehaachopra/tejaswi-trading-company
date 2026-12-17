"use client";

import { DateInput } from "~/components/ui/date-input";
import { FieldMessage } from "~/components/ui/field-message";
import { RequiredMark } from "~/components/ui/required-mark";
import { Spinner } from "~/components/ui/icons/spinner";
import { rupees } from "~/lib/format";
import { cn } from "~/lib/utils";

import { fieldRow, input } from "../shared/form-basics";
import { usePurchaseEdit } from "./state";
import { RemarksRow } from "../shared/remarks-row";

// length follows purchases.vehicle_number
const VEHICLE_MAX = 15;

// an edit's Details card, as a purchase's: the vehicle the goods came in (optional; capital letters and digits only)
// and the remarks (typed or spoken), each a row: label left, box right (side by side on a wider screen); Save follows
export function DetailsCard() {
  const { ts, vehicle, setVehicle, remarks, setRemarks } = usePurchaseEdit();
  return (
    <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
      <label className={fieldRow}>
        <span>{ts("vehicle")}</span>
        <input
          value={vehicle}
          maxLength={VEHICLE_MAX}
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          placeholder="KA01AB1234"
          onChange={(e) =>
            setVehicle(
              e.target.value
                .toUpperCase()
                .replace(/[^A-Z0-9]/g, "")
                .slice(0, VEHICLE_MAX),
            )
          }
          className={cn(input(false), "tabular uppercase")}
        />
      </label>
      <RemarksRow value={remarks} onChange={setRemarks} />
    </div>
  );
}

// the day as a row, as a sale's (within the purchase's own month, never after today; it's the bill's date too), level
// with the left column above; then Save changes with the new total on it, and why a save failed
export function SaveBlock() {
  const { te, ts, tc, billDay, setBillDay, dayMin, dayMax, tried, total, saving, save, saveError } =
    usePurchaseEdit();
  return (
    <>
      {/* (not a label: a tap between two days would close the calendar) */}
      <div className={cn(fieldRow, "mb-3 sm:w-[calc(50%-0.75rem)]")}>
        <span>
          {tc("q.date")}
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
          aria-invalid={(tried && billDay === "") || undefined}
          className={input(billDay === "")}
        />
      </div>
      <button
        type="button"
        data-recheck
        onClick={() => void save()}
        disabled={saving}
        aria-busy={saving}
        className="flex min-h-14 w-full items-center justify-center gap-2 rounded-control bg-chestnut px-4 font-heading text-lg font-bold text-ivory shadow-md transition-colors hover:bg-chestnut/90 aria-busy:opacity-80"
      >
        {saving ? (
          <>
            <Spinner className="size-5" />
            <span>{ts("saving")}</span>
          </>
        ) : (
          <>
            <span>{te("save")}</span>
            <span className="tabular">{rupees(total)}</span>
          </>
        )}
      </button>
      {saveError && <FieldMessage className="mt-0">{saveError}</FieldMessage>}
    </>
  );
}
