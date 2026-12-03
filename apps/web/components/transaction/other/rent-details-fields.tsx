"use client";

import { IndianRupee } from "lucide-react";
import { useTranslations } from "next-intl";

import { fieldClass } from "~/components/ui/card-form";
import { DateInput } from "~/components/ui/date-input";
import { MicButton } from "~/components/ui/mic-button";
import { NumberInput } from "~/components/ui/number-input";
import { wordsToNumber } from "~/lib/number-words";
import { cn } from "~/lib/utils";
import { useGodowns } from "~/providers/stock";

import { startOfIndiaDay } from "../../account/balance";
import { Field, FieldRows } from "../../account/party/party-fields";
import { PickMenu } from "../../stock/pick-menu";

// a place rented from a landlord, as typed: a godown or an office (goods are kept in both), its name (godowns.godown_name,
// 20), the rent for a month, how often it's paid, from when, and the security deposit (optional)
export const PLACE_TYPES = ["godown", "office"] as const;
const EVERY = [1, 3, 6, 12];
const NAME_MAX = 20;
export type PlaceDraft = {
  type: (typeof PLACE_TYPES)[number] | null;
  name: string;
  monthlyRent: string;
  every: number | null;
  usedFrom: string;
  deposit: string;
};
export const emptyPlace = (): PlaceDraft => ({ type: null, name: "", monthlyRent: "", every: null, usedFrom: "", deposit: "" });

// a place's name: letters, digits, spaces and & . - only
const placeChars = (v: string) => v.replace(/[^A-Za-z0-9 &.-]/g, "").slice(0, NAME_MAX);

// rent over this a month has TDS cut on each payment
const RENT_TDS_FROM = 50_000;

const input = (bad: boolean) => `min-h-11 w-full min-w-0 px-3 text-base placeholder:text-chestnut/60 ${fieldClass(bad)}`;

// the names the place can't take: every godown's and office's (inactive ones too) but its own saved one (`ownId`), and
// those typed for other places in the same popup
export function useTakenPlaceNames(ownId: string | null, others: string[] = []) {
  const { godowns } = useGodowns(true);
  return [...(godowns ?? []).filter((g) => g.id !== ownId).map((g) => g.godownName), ...others].map((n) => n.trim().toLowerCase());
}

// what's missing or wrong: its type, name (or one already used), rent, how often, from when (never after today), the
// deposit when typed
export function placeProblems(p: PlaceDraft, taken: string[], today: string) {
  const name = p.name.trim().toLowerCase();
  return {
    type: p.type === null,
    name: name === "",
    nameTaken: name !== "" && taken.includes(name),
    monthlyRent: !(Number(p.monthlyRent) > 0),
    every: p.every === null,
    usedFrom: p.usedFrom === "" || p.usedFrom > today,
    deposit: p.deposit !== "" && !(Number(p.deposit) > 0),
  };
}

export const placeOk = (bad: ReturnType<typeof placeProblems>) => Object.values(bad).every((b) => !b);

// the place as the save takes it (once it's right)
export const placeInput = (p: PlaceDraft) => ({
  type: p.type!,
  name: p.name.trim(),
  monthlyRent: Number(p.monthlyRent),
  rentTimingInMonths: p.every!,
  usedFrom: startOfIndiaDay(p.usedFrom),
  securityDeposit: p.deposit === "" ? null : Number(p.deposit),
});

// the Rent details fields, one to a row (label left, box or dropdown right): Place, Name, Monthly rent, Paid every,
// Rented from, Security deposit. Paid every's list and the calendar open in the flow, so a popup's part grows to them
export function RentDetailsFields({
  place,
  onChange,
  bad,
  tried,
  today,
}: {
  place: PlaceDraft;
  onChange: (patch: Partial<PlaceDraft>) => void;
  bad: ReturnType<typeof placeProblems>;
  tried: boolean;
  today: string;
}) {
  const t = useTranslations("accounts.party.form");
  const tp = useTranslations("transactions.other.partyForm");
  const show = (field: keyof typeof bad) => tried && bad[field];
  // a place saved before with another timing keeps it in the list
  const every = place.every !== null && !EVERY.includes(place.every) ? [...EVERY, place.every].sort((a, b) => a - b) : EVERY;

  return (
    <FieldRows>
      <Field label={tp("place")} required error={show("type") && t("required")}>
        <PickMenu
          label={tp("place")}
          current={place.type ? tp(`places.${place.type}`) : tp("pick")}
          options={PLACE_TYPES.map((type) => ({ id: type, name: tp(`places.${type}`) }))}
          picked={place.type}
          onPick={(type) => onChange({ type })}
          matchWidth
          inFlow
          invalid={show("type")}
        />
      </Field>
      <Field label={tp("placeName")} required error={(bad.nameTaken || show("name")) && (bad.nameTaken ? tp("placeNameTaken") : t("required"))}>
        <input
          value={place.name}
          maxLength={NAME_MAX}
          onChange={(e) => onChange({ name: placeChars(e.target.value) })}
          aria-invalid={bad.nameTaken || show("name") || undefined}
          className={input(bad.nameTaken || show("name"))}
        />
      </Field>
      <Field
        label={tp("monthlyRent")}
        required
        error={show("monthlyRent") && t("required")}
        hint={Number(place.monthlyRent) > RENT_TDS_FROM ? tp("rentTds") : undefined}
      >
        <RupeeBox value={place.monthlyRent} onChange={(monthlyRent) => onChange({ monthlyRent })} bad={show("monthlyRent")} />
      </Field>
      <Field label={tp("paidEvery")} required error={show("every") && t("required")}>
        <PickMenu
          label={tp("paidEvery")}
          current={place.every ? tp("months", { count: place.every }) : tp("pick")}
          options={every.map((n) => ({ id: String(n), name: tp("months", { count: n }) }))}
          picked={place.every === null ? null : String(place.every)}
          onPick={(n) => onChange({ every: Number(n) })}
          matchWidth
          inFlow
          invalid={show("every")}
        />
      </Field>
      <Field label={tp("rentedFrom")} required error={show("usedFrom") && t("required")}>
        <DateInput
          value={place.usedFrom}
          max={today}
          onChange={(usedFrom) => onChange({ usedFrom: usedFrom !== "" && usedFrom > today ? place.usedFrom : usedFrom })}
          calendar
          calendarBeside
          calendarInFlow
          calendarLabel={tp("rentedFrom")}
          aria-invalid={show("usedFrom") || undefined}
          className={input(show("usedFrom"))}
        />
      </Field>
      <Field label={tp("deposit")} error={show("deposit") && tp("amountBad")}>
        <RupeeBox value={place.deposit} onChange={(deposit) => onChange({ deposit })} bad={show("deposit")} />
      </Field>
    </FieldRows>
  );
}

// a money box: ₹ at its left, grouped the Indian way, and the mic beside it taking an amount said
export function RupeeBox({ value, onChange, bad }: { value: string; onChange: (v: string) => void; bad: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="relative block min-w-0 flex-1">
        <IndianRupee className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2" aria-hidden />
        <NumberInput
          value={value}
          onChange={onChange}
          decimals={2}
          maxDigits={13}
          placeholder="0"
          aria-invalid={bad || undefined}
          className={cn(input(bad), "tabular pl-9 text-right")}
        />
      </span>
      <MicButton
        throughPauses
        onText={(said) => {
          const n = wordsToNumber(said);
          if (n !== null && n > 0) onChange(String(n));
        }}
      />
    </span>
  );
}
