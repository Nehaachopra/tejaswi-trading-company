"use client";

import { ChevronLeft, IndianRupee } from "lucide-react";
import { useTranslations } from "next-intl";
import { useLayoutEffect, useRef, useState } from "react";

import { fieldClass, SubmitButton } from "~/components/ui/card-form";
import { DateInput } from "~/components/ui/date-input";
import { FieldMessage } from "~/components/ui/field-message";
import { Spinner } from "~/components/ui/icons/spinner";
import { MicButton, MicField } from "~/components/ui/mic-button";
import { Note } from "~/components/ui/note";
import { NumberInput } from "~/components/ui/number-input";
import { Sheet } from "~/components/ui/sheet";
import { Switch } from "~/components/ui/switch";
import { toast } from "~/components/ui/toast";
import { nameChars, titleCase } from "~/lib/format";
import { capPhone, phoneStartsBad, spokenDigits, wholePhone, wordsToNumber } from "~/lib/number-words";
import { cn } from "~/lib/utils";
import { useLandlord, useLandlordActions } from "~/providers/entities";
import { useGodowns } from "~/providers/stock";

import { indiaDay, startOfIndiaDay } from "../../account/balance";
import { AddressFields, Field, FieldRows, SECTION_TITLE, upiKey } from "../../account/party/party-fields";
import { partyLabel } from "../../account/party/party-kinds";
import {
  detailsOf,
  draftOf,
  emptyDraft,
  errorKey,
  type LandlordDraft,
  problems,
} from "../../entities/landlord-sheet";
import { usePhoneMatches } from "../pickers/party-finder";
import { PickMenu } from "../../stock/pick-menu";
import { MatchBox } from "../shared/customer-stage";
import type { PendingEdit, PendingEntity } from "./pending-entity";
import { Hint } from "~/components/ui/hint";

// the parts, side by side, one showing at a time: a new landlord's has Rent details (the place they rent to us), an
// edited one's doesn't
const NEW_STEPS = ["personal", "address", "rent", "other"] as const;
const EDIT_STEPS = ["personal", "address", "other"] as const;
type Step = (typeof NEW_STEPS)[number];

// lengths: name 150, short name 20, PAN 10, GSTIN 15, UPI ID 255, remarks 500 (parties, party_upi_ids); the place's
// name 20 (godowns.godown_name)
const MAX = { name: 150, shortName: 20, pan: 10, gstin: 15, upi: 255, remarks: 500, place: 20 };

// the place they rent to us, as typed: a godown or an office (goods are kept in both), its name, the rent for a month,
// how often it's paid, from when, and the security deposit (optional)
const PLACE_TYPES = ["godown", "office"] as const;
const EVERY = [1, 3, 6, 12] as const;
type PlaceDraft = {
  type: (typeof PLACE_TYPES)[number] | null;
  name: string;
  monthlyRent: string;
  every: (typeof EVERY)[number] | null;
  usedFrom: string;
  deposit: string;
};
const emptyPlace = (): PlaceDraft => ({ type: null, name: "", monthlyRent: "", every: null, usedFrom: "", deposit: "" });

// the popup's form: the landlord as typed, and (a new one) their place
export type LandlordPopupDraft = LandlordDraft & { place?: PlaceDraft };

// a place's name: letters, digits, spaces and & . - only
const placeChars = (v: string) => v.replace(/[^A-Za-z0-9 &.-]/g, "").slice(0, MAX.place);

// rent over this a month has TDS cut on each payment
const RENT_TDS_FROM = 50_000;

const input = (bad: boolean) => `min-h-11 w-full min-w-0 px-3 text-base placeholder:text-chestnut/60 ${fieldClass(bad)}`;

// an Others entry's landlord, as a popup over the page, laid out as its party popup: Personal details (the phone,
// optional: one of ours with it shows them instead, Use them or Change phone; the full name, needed; short name; PAN),
// then Address details (their one address, needed once GST registered; GST registered or not, and the GSTIN when it
// is), then Other details (the UPI ID they're paid on; remarks) with Save landlord. After the first part the full name
// takes the title's place, and each later part starts with a ‹ row back. Saved, `onSaved` gets the landlord's id (its
// ledger is then picked); Use them gets the ledger already there. Edit on a picked landlord opens it filled. A new
// one (`onDraft`) isn't saved: Save landlord hands it back, to be made with the entry (`pending`: it as typed before)
export function LandlordDetailForm({
  landlordId,
  pending,
  onClose,
  onSaved,
  onDraft,
  onEditDraft,
  onUse,
}: {
  landlordId?: string;
  pending?: LandlordPopupDraft;
  onClose: () => void;
  onSaved: (landlordId: string) => void;
  onDraft?: (made: PendingEntity) => void;
  // a picked one's changes, handed back to be saved with the entry
  onEditDraft?: (edited: PendingEdit) => void;
  onUse: (ledgerId: string) => void;
}) {
  const t = useTranslations("accounts.party.form");
  const tp = useTranslations("transactions.other.partyForm");
  const read = useLandlord(landlordId ?? null);
  const landlord = landlordId ? read.landlord : null;

  // editing: their details first (the popup waits for them)
  if (landlordId && !landlord)
    return (
      <Sheet popup open title={tp("landlord")} closeLabel={t("close")} onClose={onClose}>
        <p className="flex justify-center py-16 text-chestnut/70">
          <Spinner />
        </p>
      </Sheet>
    );
  return (
    <LandlordDetailBody
      landlordId={landlordId ?? null}
      start={pending ?? (landlord ? draftOf(landlord) : emptyDraft())}
      onClose={onClose}
      onSaved={onSaved}
      onDraft={landlordId ? undefined : onDraft}
      onEditDraft={landlordId ? onEditDraft : undefined}
      onUse={onUse}
    />
  );
}

// the popup's form: a new one (`landlordId` null) or one being edited, started once from their saved details
function LandlordDetailBody({
  landlordId,
  start,
  onClose,
  onSaved,
  onDraft,
  onEditDraft,
  onUse,
}: {
  landlordId: string | null;
  start: LandlordPopupDraft;
  onClose: () => void;
  onSaved: (landlordId: string) => void;
  onDraft?: (made: PendingEntity) => void;
  onEditDraft?: (edited: PendingEdit) => void;
  onUse: (ledgerId: string) => void;
}) {
  const t = useTranslations("accounts.party.form");
  const tp = useTranslations("transactions.other.partyForm");
  const { create, update, refreshLandlords } = useLandlordActions();
  const [draft, setDraft] = useState<LandlordDraft>(start);
  const [place, setPlaceDraft] = useState<PlaceDraft>(start.place ?? emptyPlace());
  const setPlace = (patch: Partial<PlaceDraft>) => {
    setError(null);
    setPlaceDraft((p) => ({ ...p, ...patch }));
  };
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<LandlordDraft>) => {
    setError(null);
    setDraft((d) => ({ ...d, ...patch }));
  };

  // the part showing, and the parts Next or Save was tapped on (their mistakes then show in red)
  const STEPS: readonly Step[] = landlordId ? EDIT_STEPS : NEW_STEPS;
  const [step, setStep] = useState<Step>("personal");
  const [tried, setTried] = useState<Record<Step, boolean>>({ personal: false, address: false, rent: false, other: false });
  const at = STEPS.indexOf(step);
  const count = STEPS.length;

  // one of ours with the phone typed (never the one being edited)
  const matched = usePhoneMatches(draft.phone, "customer").find((l) => l.referenceId !== landlordId) ?? null;

  // the place's name can't be another godown's or office's (inactive ones too)
  const { godowns } = useGodowns(true);
  const placeName = place.name.trim().toLowerCase();
  const nameTaken = placeName !== "" && (godowns ?? []).some((g) => g.godownName.trim().toLowerCase() === placeName);

  // what's missing or wrong in the place: its type, name, rent, how often, from when (never after today), the deposit
  const today = indiaDay(new Date());
  const rentBad = {
    type: place.type === null,
    name: placeName === "" || nameTaken,
    monthlyRent: !(Number(place.monthlyRent) > 0),
    every: place.every === null,
    usedFrom: place.usedFrom === "" || place.usedFrom > today,
    deposit: place.deposit !== "" && !(Number(place.deposit) > 0),
  };
  const showRent = (field: keyof typeof rentBad) => tried.rent && rentBad[field];

  // whether each part is right: the personal details, the address and GSTIN, the place, the UPI ID
  const bad = problems(draft);
  const right: Record<Step, boolean> = {
    personal: !matched && !bad.name && !bad.shortName && !bad.phone && !bad.pan,
    address: !bad.address && !bad.gstin,
    rent: Object.values(rentBad).every((b) => !b),
    other: !bad.upi,
  };
  const show = (field: keyof typeof bad, part: Step) => tried[part] && bad[field];

  // the parts: as tall as the one showing, the others kept out of reach
  const paneRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [height, setHeight] = useState<number | undefined>(undefined);
  useLayoutEffect(() => {
    const shown = paneRefs.current[at];
    if (!shown) return;
    const fit = () => setHeight(shown.offsetHeight);
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(shown);
    return () => watch.disconnect();
  }, [at]);
  // on sliding, the cursor goes to the ‹ row of the part shown
  const backRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const slide = (to: Step) => {
    setStep(to);
    setTimeout(() => backRefs.current[STEPS.indexOf(to)]?.focus({ preventScroll: true, focusVisible: false } as FocusOptions), 320);
  };

  // Next: on to the next part once this one is right; Save landlord on the last
  async function next(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setTried((all) => ({ ...all, [step]: true }));
    if (!right[step]) return;
    if (step !== "other") return slide(STEPS[at + 1]!);
    // a new one, with their place: handed back as typed, made only with the entry
    if (onDraft) {
      onDraft({
        entity: "landlord",
        name: titleCase(draft.name.trim()),
        sub: null,
        input: {
          kind: "landlord",
          landlord: detailsOf(draft),
          place: {
            type: place.type!,
            name: place.name.trim(),
            monthlyRent: Number(place.monthlyRent),
            rentTimingInMonths: place.every!,
            usedFrom: startOfIndiaDay(place.usedFrom),
            securityDeposit: place.deposit === "" ? null : Number(place.deposit),
          },
        },
        draft: { ...draft, place } satisfies LandlordPopupDraft,
      });
      return onClose();
    }
    // a picked one's changes: handed back as typed, saved only with the entry
    if (onEditDraft && landlordId) {
      onEditDraft({ entity: "landlord", name: titleCase(draft.name.trim()), sub: null, input: { kind: "landlord", landlord: { id: landlordId, details: detailsOf(draft) } }, draft });
      return onClose();
    }
    try {
      const details = detailsOf(draft);
      const saved = landlordId ? await update.mutateAsync({ id: landlordId, details }) : await create.mutateAsync(details);
      toast.success(t(landlordId ? "toast.saved" : "toast.added", { name: partyLabel(saved) }));
      await refreshLandlords();
      onSaved(saved.id);
      onClose();
    } catch (err) {
      setError(t(`errors.${errorKey(err)}`));
    }
  }

  // a later part's first row: ‹ and the part before, as the party popup's back row
  const backRow = (i: number) => (
    <button
      ref={(el) => {
        backRefs.current[i] = el;
      }}
      type="button"
      onClick={() => slide(STEPS[i - 1]!)}
      className="flex min-h-12 w-full items-center gap-1.5 border-b border-chestnut/15 text-left text-sm font-semibold"
    >
      <ChevronLeft className="size-5 shrink-0" aria-hidden />
      {tp(STEPS[i - 1]!)}
    </button>
  );

  // the phone: red from a first digit no phone starts with, or once Next was tried; a spoken one adds to a part typed
  const phoneBad = !!show("phone", "personal") || phoneStartsBad(draft.phone);
  const phoneSoFar = draft.phone.length >= 10 ? "" : draft.phone;

  // the UPI ID they're paid on (one): the first, typed straight in
  const upi = draft.upiIds[0]?.upiId ?? "";
  const setUpi = (upiId: string) => set({ upiIds: upiId === "" ? [] : [{ key: draft.upiIds[0]?.key ?? upiKey(), upiId }] });

  return (
    <Sheet
      popup
      open
      title={step === "personal" || draft.name.trim() === "" ? tp("landlord") : titleCase(draft.name.trim())}
      closeLabel={t("close")}
      onClose={onClose}
    >
      <form onSubmit={(e) => void next(e)} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
          {/* the parts side by side, sliding across */}
          <div className="overflow-hidden transition-[height] duration-300 motion-reduce:transition-none" style={{ height }}>
            <div
              className="flex items-start transition-transform duration-300 ease-out motion-reduce:transition-none"
              style={{ width: `${count * 100}%`, transform: `translateX(-${(at * 100) / count}%)` }}
            >
              {/* Personal details: phone (with who has it), full name, short name, PAN */}
              <div
                ref={(el) => {
                  paneRefs.current[0] = el;
                }}
                inert={step !== "personal"}
                className="@container flex min-w-0 flex-col gap-3 px-5 py-5"
                style={{ width: `${100 / count}%` }}
              >
                <FieldRows>
                  <div className="grid grid-cols-1 items-start gap-x-6 gap-y-3 @md:grid-cols-2">
                    <Field label={t("phone")}>
                      <span className="relative flex items-center gap-2">
                        <span className={cn("flex min-h-11 min-w-0 flex-1 items-center gap-2 px-3", fieldClass(phoneBad))}>
                          <span className="text-chestnut/70">+91</span>
                          <input
                            autoFocus
                            value={draft.phone}
                            inputMode="tel"
                            onChange={(e) => set({ phone: capPhone(e.target.value) })}
                            aria-invalid={phoneBad || undefined}
                            className="tabular min-w-0 flex-1 bg-transparent text-base outline-none"
                          />
                        </span>
                        {/* spoken digit by digit, through pauses until all 10 are in */}
                        <MicButton
                          onText={(said) => set({ phone: capPhone(phoneSoFar + spokenDigits(said)) })}
                          until={(heard) => wholePhone(heard, phoneSoFar)}
                        />
                      </span>
                      <Hint bad={phoneBad} className="text-xs">
                        {phoneBad && draft.phone ? t("phoneBad") : t("phoneHint")}
                      </Hint>
                    </Field>
                  </div>

                  {/* one of ours with that phone: them instead (or another phone) */}
                  {matched ? (
                    <MatchBox
                      ledger={matched}
                      onUse={() => {
                        onUse(matched.id);
                        onClose();
                      }}
                      onChangePhone={() => set({ phone: "" })}
                    />
                  ) : (
                    <>
                      <div className="grid grid-cols-1 items-start gap-x-6 gap-y-3 @md:grid-cols-2">
                        <Field label={t("name")} required error={show("name", "personal") && t("required")}>
                          <MicField
                            beside
                            onText={(said) =>
                              set({ name: nameChars(draft.name.trim() ? `${draft.name.trim()} ${said}` : said).slice(0, MAX.name) })
                            }
                          >
                            <input
                              value={draft.name}
                              maxLength={MAX.name}
                              onChange={(e) => set({ name: nameChars(e.target.value) })}
                              aria-invalid={show("name", "personal") || undefined}
                              className={input(show("name", "personal"))}
                            />
                          </MicField>
                        </Field>
                        <Field label={t("shortName")}>
                          <input
                            value={draft.shortName}
                            maxLength={MAX.shortName}
                            autoCapitalize="characters"
                            onChange={(e) => set({ shortName: e.target.value.toUpperCase().replace(/[^A-Z0-9 &.-]/g, "") })}
                            aria-invalid={show("shortName", "personal") || undefined}
                            className={cn(input(show("shortName", "personal")), "uppercase")}
                          />
                        </Field>
                      </div>
                      <div className="grid grid-cols-1 items-start gap-x-6 gap-y-3 @md:grid-cols-2">
                        <Field label={t("pan")}>
                          <input
                            value={draft.pan}
                            maxLength={MAX.pan}
                            autoCapitalize="characters"
                            onChange={(e) => set({ pan: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })}
                            placeholder="ABCDE1234F"
                            aria-invalid={show("pan", "personal") || undefined}
                            className={cn(input(show("pan", "personal")), "tabular uppercase")}
                          />
                        </Field>
                      </div>
                    </>
                  )}
                </FieldRows>
              </div>

              {/* Address details: their one address (needed once GST registered), then GST registered and the GSTIN */}
              <div
                ref={(el) => {
                  paneRefs.current[1] = el;
                }}
                inert={step !== "address"}
                className="@container flex min-w-0 flex-col gap-3 px-5 pb-5"
                style={{ width: `${100 / count}%` }}
              >
                {backRow(1)}
                <h3 className={cn(SECTION_TITLE, "pt-2")}>{tp("address")}</h3>
                <FieldRows>
                  <AddressFields
                    single
                    noHeader
                    micBeside
                    required={draft.registered}
                    address={draft.address}
                    index={0}
                    count={1}
                    tried={tried.address}
                    onChange={(patch) => set({ address: { ...draft.address, ...patch } })}
                    onRestart={() => setTried((all) => ({ ...all, address: false }))}
                    onRemove={() => undefined}
                    onMakeDefault={() => undefined}
                  />
                  {/* GST: unregistered means we pay the reverse-charge GST on their rent; registered asks the GSTIN */}
                  <div className="grid grid-cols-1 items-start gap-x-6 gap-y-3 @md:grid-cols-2">
                    <Field label={t("gstRegistered")}>
                      <span className="flex min-h-11 items-center">
                        <Switch on={draft.registered} onFlip={(registered) => set({ registered })} label={t("gstRegistered")} />
                      </span>
                    </Field>
                    {draft.registered && (
                      <Field
                        label={t("gstinRequired")}
                        required
                        error={show("gstin", "address") && t(draft.gstin ? "gstinHint" : "required")}
                      >
                        <input
                          value={draft.gstin}
                          maxLength={MAX.gstin}
                          autoCapitalize="characters"
                          onChange={(e) => set({ gstin: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })}
                          placeholder="29ABCDE1234F1Z5"
                          aria-invalid={show("gstin", "address") || undefined}
                          className={cn(input(show("gstin", "address")), "tabular uppercase")}
                        />
                      </Field>
                    )}
                  </div>
                  {!draft.registered && <Note className="text-chestnut/70">{t("unregisteredNote")}</Note>}
                </FieldRows>
              </div>

              {/* Rent details (a new landlord only): the place they rent to us, its name, rent, how often, from when, deposit */}
              {STEPS.includes("rent") && (
                <div
                  ref={(el) => {
                    paneRefs.current[STEPS.indexOf("rent")] = el;
                  }}
                  inert={step !== "rent"}
                  className="@container flex min-w-0 flex-col gap-3 px-5 pb-5"
                  style={{ width: `${100 / count}%` }}
                >
                  {backRow(STEPS.indexOf("rent"))}
                  <h3 className={cn(SECTION_TITLE, "pt-2")}>{tp("rent")}</h3>
                  <FieldRows>
                    {/* the place: a godown or an office, and its name */}
                    <div className="grid grid-cols-1 items-start gap-x-6 gap-y-3 @md:grid-cols-2">
                      <Field label={tp("place")} required error={showRent("type") && t("required")}>
                        <PickMenu
                          label={tp("place")}
                          current={place.type ? tp(`places.${place.type}`) : tp("pick")}
                          options={PLACE_TYPES.map((type) => ({ id: type, name: tp(`places.${type}`) }))}
                          picked={place.type}
                          onPick={(type) => setPlace({ type })}
                          matchWidth
                          invalid={showRent("type")}
                        />
                      </Field>
                      <Field
                        label={tp("placeName")}
                        required
                        error={(nameTaken || showRent("name")) && (nameTaken ? tp("placeNameTaken") : t("required"))}
                      >
                        <input
                          value={place.name}
                          maxLength={MAX.place}
                          onChange={(e) => setPlace({ name: placeChars(e.target.value) })}
                          aria-invalid={nameTaken || showRent("name") || undefined}
                          className={input(nameTaken || showRent("name"))}
                        />
                      </Field>
                    </div>
                    {/* the rent for a month and how often it's paid */}
                    <div className="grid grid-cols-1 items-start gap-x-6 gap-y-3 @md:grid-cols-2">
                      <Field
                        label={tp("monthlyRent")}
                        required
                        error={showRent("monthlyRent") && t("required")}
                        hint={Number(place.monthlyRent) > RENT_TDS_FROM ? tp("rentTds") : undefined}
                      >
                        <RupeeBox value={place.monthlyRent} onChange={(monthlyRent) => setPlace({ monthlyRent })} bad={showRent("monthlyRent")} />
                      </Field>
                      <Field label={tp("paidEvery")} required error={showRent("every") && t("required")}>
                        <PickMenu
                          label={tp("paidEvery")}
                          current={place.every ? tp("months", { count: place.every }) : tp("pick")}
                          options={EVERY.map((every) => ({ id: String(every), name: tp("months", { count: every }) }))}
                          picked={place.every === null ? null : String(place.every)}
                          onPick={(every) => setPlace({ every: Number(every) as PlaceDraft["every"] })}
                          matchWidth
                          inFlow
                          invalid={showRent("every")}
                        />
                      </Field>
                    </div>
                    {/* from when, and the security deposit */}
                    <div className="grid grid-cols-1 items-start gap-x-6 gap-y-3 @md:grid-cols-2">
                      <Field label={tp("rentedFrom")} required error={showRent("usedFrom") && t("required")}>
                        <DateInput
                          value={place.usedFrom}
                          max={today}
                          onChange={(usedFrom) => setPlace({ usedFrom: usedFrom !== "" && usedFrom > today ? place.usedFrom : usedFrom })}
                          calendar
                          calendarBeside
                          calendarInFlow
                          calendarLabel={tp("rentedFrom")}
                          aria-invalid={showRent("usedFrom") || undefined}
                          className={input(showRent("usedFrom"))}
                        />
                      </Field>
                      <Field label={tp("deposit")} error={showRent("deposit") && tp("amountBad")}>
                        <RupeeBox value={place.deposit} onChange={(deposit) => setPlace({ deposit })} bad={showRent("deposit")} />
                      </Field>
                    </div>
                  </FieldRows>
                </div>
              )}

              {/* Other details: the UPI ID they're paid on, then remarks */}
              <div
                ref={(el) => {
                  paneRefs.current[STEPS.indexOf("other")] = el;
                }}
                inert={step !== "other"}
                className="@container flex min-w-0 flex-col gap-3 px-5 pb-5"
                style={{ width: `${100 / count}%` }}
              >
                {backRow(STEPS.indexOf("other"))}
                <h3 className={cn(SECTION_TITLE, "pt-2")}>{tp("other")}</h3>
                <FieldRows>
                  <div className="grid grid-cols-1 items-start gap-x-6 gap-y-3 @md:grid-cols-2">
                    <Field label={t("upiIds")} error={show("upi", "other") && t("upiBad")}>
                      <input
                        value={upi}
                        maxLength={MAX.upi}
                        autoCapitalize="none"
                        onChange={(e) => setUpi(e.target.value.replace(/\s/g, "").toLowerCase())}
                        placeholder="name@bank"
                        aria-invalid={show("upi", "other") || undefined}
                        className={input(show("upi", "other"))}
                      />
                    </Field>
                  </div>
                  <div className="grid grid-cols-1 items-start gap-x-6 gap-y-3 @md:grid-cols-2">
                    <Field label={t("remarks")}>
                      <textarea
                        value={draft.remarks}
                        maxLength={MAX.remarks}
                        rows={2}
                        onChange={(e) => set({ remarks: e.target.value })}
                        className={cn("min-h-11 w-full min-w-0 px-3 py-2.5 text-base", fieldClass(false))}
                      />
                    </Field>
                  </div>
                </FieldRows>
              </div>
            </div>
          </div>
        </div>

        {/* Next (Save landlord on the last part), the one line saying what's missing under it */}
        {!(step === "personal" && matched) && (
          <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
            <SubmitButton busy={create.isPending || update.isPending}>{step === "other" ? tp("saveLandlord") : tp("next")}</SubmitButton>
            {tried[step] && !right[step] && <FieldMessage className="mt-0">{t("errors.fill")}</FieldMessage>}
            {error && <FieldMessage className="mt-0">{error}</FieldMessage>}
          </footer>
        )}
      </form>
    </Sheet>
  );
}

// a money box: ₹ at its left, grouped the Indian way, and the mic beside it taking an amount said
function RupeeBox({ value, onChange, bad }: { value: string; onChange: (v: string) => void; bad: boolean }) {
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
