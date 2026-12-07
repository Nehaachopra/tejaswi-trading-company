"use client";

import { IndianRupee } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";

import { fieldClass } from "~/components/ui/card-form";
import { DateInput } from "~/components/ui/date-input";
import { FieldMessage } from "~/components/ui/field-message";
import { Hint } from "~/components/ui/hint";
import { NumberInput } from "~/components/ui/number-input";
import { RequiredMark } from "~/components/ui/required-mark";
import { Switch } from "~/components/ui/switch";
import { cn } from "~/lib/utils";
import { useLandlordChoices } from "~/providers/entities";
import type { RouterOutputs } from "@repo/trpc/client";

import { type AddressDraft, addressProblems, emptyAddress } from "../../account/party/party-fields";
import { LandlordSearch } from "../../entities/landlord-search";
import { fieldRow } from "../../transaction/shared/form-basics";
import { PickMenu } from "../pick-menu";

export type Godown = RouterOutputs["inventory"]["godown"]["get"];
type StateCode = NonNullable<AddressDraft["stateCode"]>;

// lengths and limits follow the godowns table: name 20, rent a money column; rent is paid every 1 to 12 months
export const NAME_MAX = 20;
const RENT_MAX = 9_999_999_999_999;
const EVERY_MAX = 12;
// how often, kept between 1 and 12 while it's typed (0 can't be typed; past 12 becomes 12)
const capEvery = (v: string) =>
  v === "" ? "" : Number(v) < 1 ? "" : String(Math.min(Number(v), EVERY_MAX));

// a godown's name: letters, digits, spaces and . & - ("Godown 2", "K.R. Market")
export const godownNameChars = (v: string) => v.replace(/[^a-zA-Z0-9 .&-]/g, "");

// a godown as typed: Property details (name, godown or office, rented with its rent, how often and landlord, in use
// from; on an edit the Main and Active switches), then Address details (the whole address)
export type GodownDraft = {
  godownName: string;
  type: "godown" | "office";
  ownership: "rented" | "owned";
  rent: string;
  rentEvery: string;
  usedFrom: string;
  landlordId: string | null;
  address: AddressDraft;
  // an edit's switches: the main godown moving here, and it being active
  makeMain: boolean;
  isActive: boolean;
};

// our place of business, as the settings keep it: a new godown's address starts as it
export type PlaceOfBusiness = {
  addressLine1: string;
  landmark: string;
  city: string;
  district: string;
  state: string;
  stateCode: string;
  postalCode: string;
};

// an address filled from our place of business (empty until that's in hand)
export const placeAddress = (place: PlaceOfBusiness | undefined): AddressDraft => {
  const a = emptyAddress(true);
  return place
    ? {
        ...a,
        addressLine1: place.addressLine1,
        landmark: place.landmark,
        city: place.city,
        district: place.district,
        state: place.state,
        stateCode: place.stateCode as StateCode,
        postalCode: place.postalCode,
      }
    : a;
};

export const emptyDraft = (place: PlaceOfBusiness | undefined): GodownDraft => ({
  godownName: "",
  type: "godown",
  ownership: "rented",
  rent: "",
  rentEvery: "1",
  usedFrom: "",
  landlordId: null,
  address: placeAddress(place),
  makeMain: false,
  isActive: true,
});

// a saved godown as a draft; one saved before its address was asked in parts starts from our place of business
export const draftFrom = (g: Godown, place: PlaceOfBusiness | undefined): GodownDraft => ({
  godownName: g.godownName,
  type: g.type,
  ownership: g.ownership,
  rent: g.rent == null ? "" : String(g.rent),
  rentEvery: g.rentTimingInMonths == null ? "" : String(g.rentTimingInMonths),
  usedFrom: g.usedFrom ? new Date(g.usedFrom).toISOString().slice(0, 10) : "",
  landlordId: g.landlordId,
  address: g.address
    ? {
        ...emptyAddress(true),
        addressLine1: g.address.addressLine1,
        addressLine2: g.address.addressLine2 ?? "",
        landmark: g.address.landmark ?? "",
        city: g.address.city,
        district: g.address.district,
        state: g.address.state,
        stateCode: g.address.stateCode,
        postalCode: g.address.postalCode,
      }
    : placeAddress(place),
  makeMain: false,
  isActive: g.isActive,
});

// today as the date box keeps it (local day, not UTC)
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

// what's wrong in Property details, field by field
export function propertyProblems(d: GodownDraft) {
  const rented = d.ownership === "rented";
  const name = d.godownName.trim();
  const every = d.rentEvery.trim();
  return {
    godownName: name === "" || name.length > NAME_MAX,
    rent:
      rented &&
      !(
        /^\d+(\.\d{1,2})?$/.test(d.rent.trim()) &&
        Number(d.rent) > 0 &&
        Number(d.rent) <= RENT_MAX
      ),
    rentEvery:
      rented &&
      every !== "" &&
      !(/^\d+$/.test(every) && Number(every) >= 1 && Number(every) <= EVERY_MAX),
    landlordId: rented && d.landlordId === null,
    usedFrom: d.usedFrom !== "" && d.usedFrom > today(),
  };
}

export const propertyOk = (d: GodownDraft) =>
  Object.values(propertyProblems(d)).every((bad) => !bad);
export const addressOk = (d: GodownDraft) =>
  Object.values(addressProblems(d.address)).every((bad) => !bad);

// the details as the API takes them; an owned godown sends no rental details (the server drops them too)
export function draftInput(d: GodownDraft) {
  const rented = d.ownership === "rented";
  const a = d.address;
  return {
    godownName: d.godownName.trim(),
    type: d.type,
    ownership: d.ownership,
    rent: rented ? Number(d.rent) : null,
    rentTimingInMonths: rented && d.rentEvery.trim() !== "" ? Number(d.rentEvery) : null,
    usedFrom: d.usedFrom || null,
    landlordId: rented ? d.landlordId : null,
    address: {
      addressLine1: a.addressLine1.trim(),
      addressLine2: a.addressLine2.trim(),
      landmark: a.landmark.trim(),
      city: a.city.trim(),
      district: a.district.trim(),
      state: a.state.trim(),
      stateCode: a.stateCode!,
      postalCode: a.postalCode,
    },
  };
}

const input = (bad: boolean) =>
  `min-h-11 w-full min-w-0 px-3 text-base placeholder:text-chestnut/60 ${fieldClass(bad)}`;

// Property details as rows (label left, box right): name, godown or office, rented (rent, how often, landlord), in use
// from
export function PropertyFields({
  draft,
  onChange,
  tried,
  nameTaken = false,
}: {
  // another godown has the name typed (the server said so on Save)
  nameTaken?: boolean;
  draft: GodownDraft;
  onChange: (patch: Partial<GodownDraft>) => void;
  tried: boolean;
}) {
  const t = useTranslations("stock.form");
  const bad = propertyProblems(draft);
  const show = (field: keyof typeof bad) => tried && bad[field];
  // the landlords to pick from
  const landlords = useLandlordChoices(draft.ownership === "rented");

  return (
    <div className="flex flex-col gap-3">
      {/* the name */}
      <label className={fieldRow}>
        <span>
          {t("name")}
          <RequiredMark />
        </span>
        <input
          value={draft.godownName}
          maxLength={NAME_MAX}
          onChange={(e) => onChange({ godownName: godownNameChars(e.target.value) })}
          placeholder={t("namePlaceholder")}
          aria-invalid={show("godownName") || nameTaken || undefined}
          className={input(show("godownName") || nameTaken)}
        />
        {show("godownName") ? (
          <FieldMessage className="mt-0">{t("errors.required")}</FieldMessage>
        ) : (
          nameTaken && <FieldMessage className="mt-0">{t("errors.taken")}</FieldMessage>
        )}
      </label>

      {/* a godown or an office, from a dropdown (opening in place, as Move's To) */}
      <div className={fieldRow}>
        <span>{t("type")}</span>
        <PickMenu
          label={t("type")}
          current={t(draft.type)}
          options={(["godown", "office"] as const).map((k) => ({ id: k, name: t(k) }))}
          picked={draft.type}
          inFlow
          onPick={(type) => onChange({ type })}
        />
      </div>

      {/* owned or rented, from a dropdown (opening in place, as Move's To) */}
      <div className={fieldRow}>
        <span>{t("ownership")}</span>
        <PickMenu
          label={t("ownership")}
          current={t(draft.ownership)}
          options={(["owned", "rented"] as const).map((k) => ({ id: k, name: t(k) }))}
          picked={draft.ownership}
          inFlow
          onPick={(ownership) => onChange({ ownership })}
        />
      </div>

      {/* rented: the rent, how often it's paid, the landlord */}
      {draft.ownership === "rented" && (
        <>
          <label className={fieldRow}>
            <span>
              {t("rent")}
              <RequiredMark />
            </span>
            {/* ₹ inside the box, on the left */}
            <span className="relative block">
              <IndianRupee
                className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2"
                aria-hidden
              />
              <NumberInput
                value={draft.rent}
                decimals={2}
                maxDigits={13}
                onChange={(v) => onChange({ rent: v })}
                placeholder="25,000"
                aria-invalid={show("rent") || undefined}
                className={cn(input(show("rent")), "tabular pl-10")}
              />
            </span>
            {show("rent") && <FieldMessage className="mt-0">{t("errors.rent")}</FieldMessage>}
          </label>
          <label className={fieldRow}>
            <span>{t("rentEvery")}</span>
            {/* "months" inside the box, on the right */}
            <span className="relative block">
              <NumberInput
                value={draft.rentEvery}
                maxDigits={2}
                onChange={(v) => onChange({ rentEvery: capEvery(v) })}
                aria-invalid={show("rentEvery") || undefined}
                className={cn(input(show("rentEvery")), "tabular pr-20")}
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-chestnut/70">
                {t("months")}
              </span>
            </span>
            {show("rentEvery") && (
              <FieldMessage className="mt-0">
                {t("errors.rentEvery", { max: EVERY_MAX })}
              </FieldMessage>
            )}
            {/* what the months are */}
            <Hint className="text-xs">{t("rentEveryHint")}</Hint>
          </label>
          <div className={fieldRow}>
            <span>
              {t("landlord")}
              <RequiredMark />
            </span>
            <LandlordSearch
              landlords={landlords.landlords ?? []}
              loading={landlords.loading}
              picked={draft.landlordId}
              onPick={(landlordId) => onChange({ landlordId })}
              invalid={show("landlordId")}
            />
            {show("landlordId") && (
              <FieldMessage className="mt-0">{t("errors.landlord")}</FieldMessage>
            )}
          </div>
        </>
      )}

      {/* in use from (never a day still to come) */}
      <label className={fieldRow}>
        <span>{t("usedFrom")}</span>
        {/* the calendar as its own button beside the box, opening in the card (it grows); a day after today is left as it was */}
        <DateInput
          calendar
          calendarBeside
          calendarInFlow
          value={draft.usedFrom}
          max={today()}
          onChange={(d) => onChange({ usedFrom: d !== "" && d > today() ? draft.usedFrom : d })}
          calendarLabel={t("usedFrom")}
          aria-invalid={show("usedFrom") || undefined}
          className={input(show("usedFrom"))}
        />
        {show("usedFrom") && <FieldMessage className="mt-0">{t("errors.futureDate")}</FieldMessage>}
      </label>
    </div>
  );
}

// an edit's Other details as rows: Active, then (while active) Main godown. A switch that can't go off stays on, the
// reason under it
export function StatusFields({
  draft,
  onChange,
  saved,
}: {
  draft: GodownDraft;
  onChange: (patch: Partial<GodownDraft>) => void;
  saved: Godown;
}) {
  const t = useTranslations("stock.form");
  const tg = useTranslations("stock.godowns");
  const activeLabel = useId();
  const mainLabel = useId();
  // why Active can't be switched off, and which switch was just refused: each refused tap shows its reason afresh (a new
  // key), so it comes back every time, not only the first
  const activeBlock = saved.isMain
    ? tg("isMainNow")
    : saved.productCount > 0
      ? tg("holdsStock")
      : null;
  const [refused, setRefused] = useState<{ which: "active" | "main"; tap: number } | null>(null);
  const refuse = (which: "active" | "main") =>
    setRefused((r) => ({ which, tap: (r?.tap ?? 0) + 1 }));

  return (
    <div className="flex flex-col gap-3">
      {/* Active, then (while active) Main */}
      <div className={fieldRow}>
        <span id={activeLabel}>{t("active")}</span>
        <span className="flex min-h-11 items-center">
          <Switch
            on={draft.isActive}
            onFlip={(on) => {
              if (!on && saved.isActive && activeBlock) return refuse("active");
              setRefused(null);
              // (made inactive, the main godown can't move here)
              onChange(on ? { isActive: true } : { isActive: false, makeMain: false });
            }}
            labelledBy={activeLabel}
          />
        </span>
        {refused?.which === "active" && activeBlock && (
          <FieldMessage key={refused.tap} className="mt-0">
            {activeBlock}
          </FieldMessage>
        )}
        {/* what being active means */}
        <Hint className="text-xs">{t("activeHint")}</Hint>
      </div>
      {draft.isActive && (
        <div className={fieldRow}>
          <span id={mainLabel}>{t("mainGodown")}</span>
          <span className="flex min-h-11 items-center">
            <Switch
              on={saved.isMain || draft.makeMain}
              onFlip={(on) => {
                if (!on && saved.isMain) return refuse("main");
                setRefused(null);
                onChange({ makeMain: on });
              }}
              labelledBy={mainLabel}
            />
          </span>
          {refused?.which === "main" && (
            <FieldMessage key={refused.tap} className="mt-0">
              {tg("isMainNow")}
            </FieldMessage>
          )}
          {/* what the main godown is */}
          <Hint className="text-xs">{t("mainHint")}</Hint>
        </div>
      )}
    </div>
  );
}
