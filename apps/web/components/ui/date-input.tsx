"use client";

import { Calendar as CalendarIcon, X } from "lucide-react";
import { useLocale } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { Calendar } from "./calendar";

// a day ("2026-10-30") as read out: "30 October 2026", month names in the app's language
export function dayInWords(day: string, locale: string) {
  return new Date(`${day}T12:00:00+05:30`).toLocaleDateString(`${locale}-IN`, { day: "numeric", month: "long", year: "numeric" });
}

// a date field that reads "30 October 2026" instead of the browser's own digits; the browser's date picker sits
// invisibly over it, so a tap or click opens it. The value in and out is "yyyy-mm-dd". With `calendarLabel` a calendar
// button beside it opens the picker too. With `calendar` the app's own Calendar opens under the field instead of the
// browser's picker; with `calendarBeside` too, its calendar mark is a button beside the field (where a mic sits beside
// other boxes) instead of inside it; with `calendarInFlow` too, the calendar opens in the page's flow, pushing what's below
// down, for a box that clips what overflows it (a popup's sliding parts)
export function DateInput({
  value,
  onChange,
  className,
  placeholder,
  calendarLabel,
  calendar = false,
  calendarBeside = false,
  calendarInFlow = false,
  clearLabel,
  ...rest
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "onChange"> & {
  value: string;
  onChange: (day: string) => void;
  calendarLabel?: string;
  calendar?: boolean;
  calendarBeside?: boolean;
  calendarInFlow?: boolean;
  // an optional day: an × at the field's end, once a day is picked, takes it off (its label read out)
  clearLabel?: string;
}) {
  const locale = useLocale();
  const picker = useRef<HTMLInputElement>(null);
  if (calendar)
    return (
      <CalendarField
        value={value}
        onChange={onChange}
        className={className}
        placeholder={placeholder}
        calendarLabel={calendarLabel}
        beside={calendarBeside}
        inFlow={calendarInFlow}
        clearLabel={clearLabel}
        {...rest}
      />
    );
  const field = (
    <span className={`relative flex items-center ${className ?? ""}`}>
      <span className={value ? "" : "text-chestnut/50"}>{value ? dayInWords(value, locale) : placeholder}</span>
      <input
        {...rest}
        ref={picker}
        type="date"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        // desktop browsers open the picker only from its icon, so open it on any click
        onClick={(e) => {
          try {
            e.currentTarget.showPicker();
          } catch {
            // no showPicker: the browser opens it itself
          }
        }}
        className="absolute inset-0 cursor-pointer opacity-0"
      />
    </span>
  );
  if (!calendarLabel) return field;
  return (
    <span className="flex items-center gap-2">
      <span className="min-w-0 flex-1">{field}</span>
      <button
        type="button"
        aria-label={calendarLabel}
        onClick={() => {
          try {
            picker.current?.showPicker();
          } catch {
            picker.current?.focus();
          }
        }}
        className="grid size-11 shrink-0 place-items-center rounded-control transition-opacity hover:bg-chestnut/20"
      >
        <CalendarIcon className="size-5" aria-hidden />
      </button>
    </span>
  );
}

// the field with the app's Calendar: the day in words with a calendar mark, a tap opens the month under it; a day
// picked closes it, as do Escape and a tap outside. The cursor comes back to the field
function CalendarField({
  value,
  onChange,
  className,
  placeholder,
  calendarLabel,
  min,
  max,
  id,
  disabled,
  beside = false,
  inFlow = false,
  clearLabel,
  ...rest
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "onChange"> & {
  value: string;
  onChange: (day: string) => void;
  calendarLabel?: string;
  // the calendar mark as its own button beside the field
  beside?: boolean;
  // the calendar pushes what's below down instead of opening over it
  inFlow?: boolean;
  clearLabel?: string;
}) {
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <span ref={box} className={beside ? `relative flex min-w-0 items-center gap-2 ${inFlow ? "flex-wrap" : ""}` : "relative block"}>
      {/* the field, with the × that takes an optional day off at its end */}
      <span className={beside ? "relative block min-w-0 flex-1" : "relative block"}>
        <button
          ref={button}
          type="button"
          id={id}
          disabled={disabled}
          aria-expanded={open}
          aria-invalid={rest["aria-invalid"]}
          onClick={() => setOpen((o) => !o)}
          className={`flex w-full items-center justify-between gap-3 text-left ${clearLabel && value ? "pr-11" : ""} ${className ?? ""}`}
        >
          <span className={value ? "" : "text-chestnut/50"}>{value ? dayInWords(value, locale) : placeholder}</span>
          {!beside && !(clearLabel && value) && <CalendarIcon className="size-5 shrink-0" aria-hidden />}
        </button>
        {clearLabel && value && !disabled && (
          <button
            type="button"
            onClick={() => {
              onChange("");
              setOpen(false);
              button.current?.focus();
            }}
            aria-label={clearLabel}
            className="absolute right-1.5 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-control hover:bg-chestnut/10"
          >
            <X className="size-4" aria-hidden />
          </button>
        )}
      </span>
      {/* beside: the calendar mark as a round button, as a mic beside a box */}
      {beside && (
        <button
          type="button"
          disabled={disabled}
          onClick={() => setOpen((o) => !o)}
          aria-label={calendarLabel}
          aria-expanded={open}
          className="grid size-9 shrink-0 place-items-center rounded-control text-chestnut transition-colors hover:bg-chestnut/10"
        >
          <CalendarIcon className="size-5" aria-hidden />
        </button>
      )}
      {open && (
        <span className={inFlow ? "mt-2 block w-full max-w-80 basis-full" : "absolute left-0 top-full z-30 mt-2 block w-full max-w-80"}>
          <Calendar
            value={value}
            min={typeof min === "string" ? min : undefined}
            max={typeof max === "string" ? max : undefined}
            label={calendarLabel ?? ""}
            onPick={(day) => {
              onChange(day);
              setOpen(false);
              button.current?.focus();
            }}
          />
        </span>
      )}
    </span>
  );
}
