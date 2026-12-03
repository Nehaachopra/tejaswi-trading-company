"use client";

import { DateInput } from "~/components/ui/date-input";
import { FieldMessage } from "~/components/ui/field-message";
import { MicField } from "~/components/ui/mic-button";
import { RequiredMark } from "~/components/ui/required-mark";
import { Spinner } from "~/components/ui/icons/spinner";
import { rupees } from "~/lib/format";
import { cn } from "~/lib/utils";

import { indiaDay } from "../../account/balance";
import { fieldRow, input, REMARKS_MAX } from "../shared/form-basics";
import { useOtherEntry } from "./state";

// the narration: why the entry is made (required: a journal needs its reason), a row as a sale's remarks
export function DetailsCard() {
  const { t, remarks, setRemarks, tried } = useOtherEntry();
  const bad = tried && remarks.trim() === "";
  return (
    <label className={fieldRow}>
      <span>
        {t("why")}
        <RequiredMark />
      </span>
      <MicField
        beside
        onText={(said) =>
          setRemarks((v) => (v.trim() ? `${v.trim()} ${said}` : said).slice(0, REMARKS_MAX))
        }
      >
        {/* two lines on a phone, one on a wider screen; one paragraph (Enter adds no line) */}
        <textarea
          rows={2}
          value={remarks}
          maxLength={REMARKS_MAX}
          placeholder={t("whyHint")}
          onChange={(e) => setRemarks(e.target.value.replace(/[\r\n]+/g, " "))}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.preventDefault();
          }}
          aria-invalid={bad || undefined}
          className={cn(input(bad), "block resize-none py-2.5 leading-6 sm:h-11 sm:min-h-0")}
        />
      </MicField>
    </label>
  );
}

// the day as a row, on the app's calendar (today to start with; never after it), then Save with the amount on it, and
// why a save failed
export function SaveBlock() {
  const { t, tc, day, setDay, tried, value, saving, creating, save, saveError } = useOtherEntry();
  const busy = saving || creating;
  const today = indiaDay(new Date());
  return (
    <>
      {/* a whole row as the narration's, so both boxes start at the same place; the date's box kept short */}
      <label className={cn(fieldRow, "mb-3")}>
        <span>
          {tc("q.date")}
          <RequiredMark />
        </span>
        <div className="sm:w-1/2">
          <DateInput
            calendar
            calendarBeside
            value={day}
            max={today}
            // a day after today is left as it was
            onChange={(d) => setDay(d !== "" && d > today ? day : d)}
            calendarLabel={tc("q.date")}
            aria-invalid={(tried && day === "") || undefined}
            className={input(day === "")}
          />
        </div>
      </label>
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
            <span>{t("saving")}</span>
          </>
        ) : (
          <>
            <span>{t("save")}</span>
            <span className="tabular">{rupees(value)}</span>
          </>
        )}
      </button>
      {saveError && <FieldMessage className="mt-0">{saveError}</FieldMessage>}
    </>
  );
}
