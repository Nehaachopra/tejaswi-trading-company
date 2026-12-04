"use client";

import { ChevronLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { useLayoutEffect, useRef, useState } from "react";

import { fieldClass, SubmitButton } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { Spinner } from "~/components/ui/icons/spinner";
import { MicButton, MicField } from "~/components/ui/mic-button";
import { Note } from "~/components/ui/note";
import { Sheet } from "~/components/ui/sheet";
import { Switch } from "~/components/ui/switch";
import { toast } from "~/components/ui/toast";
import { nameChars, titleCase } from "~/lib/format";
import { capPhone, phoneStartsBad, spokenDigits, wholePhone } from "~/lib/number-words";
import { cn } from "~/lib/utils";
import { useLandlord, useLandlordActions } from "~/providers/entities";

import { indiaDay } from "../../account/balance";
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
import { MatchBox } from "../shared/customer-stage";
import { type PendingEdit, type PendingEntity, type SameAsOther } from "./pending-entity";
import { emptyPlace, type PlaceDraft, placeInput, placeOk, placeProblems, RentDetailsFields, RupeeBox, useTakenPlaceNames } from "./rent-details-fields";
import { Hint } from "~/components/ui/hint";

// the parts, side by side, one showing at a time: a new landlord's has Rent details (the place they rent to us); an
// edited one's, or a new one's opened again, doesn't (Edit rent details on its card changes its places)
const NEW_STEPS = ["personal", "address", "rent", "other"] as const;
const EDIT_STEPS = ["personal", "address", "other"] as const;
type Step = (typeof NEW_STEPS)[number];

// lengths: name 150, short name 20, PAN 10, GSTIN 15, UPI ID 255, remarks 500 (parties, party_upi_ids)
const MAX = { name: 150, shortName: 20, pan: 10, gstin: 15, upi: 255, remarks: 500 };

// the popup's form: the landlord as typed, and (a new one) the place they rent to us, with any more added in its Edit
// rent details
// rent details, and the rent owed to them on 1 April
export type LandlordPopupDraft = LandlordDraft & { place?: PlaceDraft; morePlaces?: PlaceDraft[]; balance?: string };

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
  same,
}: {
  // the credit's: never the debit's own (refused in the popup, its fields started again)
  same?: SameAsOther;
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
      same={same}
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
  same,
}: {
  same?: SameAsOther;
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
  const to = useTranslations("transactions.other");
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
  // a saved one, or a new one opened again (its places are then changed in Edit rent details): no Rent details part
  const STEPS: readonly Step[] = landlordId || start.place ? EDIT_STEPS : NEW_STEPS;
  // a new one's places added in Edit rent details, kept as they are
  const morePlaces = start.morePlaces ?? [];
  // a new one only: the rent owed to them on 1 April
  const [balance, setBalance] = useState(start.balance ?? "");
  const [step, setStep] = useState<Step>("personal");
  const [tried, setTried] = useState<Record<Step, boolean>>({ personal: false, address: false, rent: false, other: false });
  const at = STEPS.indexOf(step);
  const count = STEPS.length;

  // one of ours with the phone typed (never the one being edited)
  const matched = usePhoneMatches(draft.phone, "customer").find((l) => l.referenceId !== landlordId) ?? null;

  // the place: its name can't be another godown's or office's; what's missing or wrong in it
  const today = indiaDay(new Date());
  const rentBad = placeProblems(place, useTakenPlaceNames(null), today);

  // whether each part is right: the personal details, the address and GSTIN, the place, the UPI ID
  const bad = problems(draft);
  const right: Record<Step, boolean> = {
    personal: !matched && !bad.name && !bad.shortName && !bad.phone && !bad.pan,
    address: !bad.address && !bad.gstin,
    rent: placeOk(rentBad),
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

  // the debit's own (the credit's popup): said above Next, back on Personal details with everything kept as typed.
  // Matched by phone: the phone red, why under it; otherwise the full name red (each until it's changed)
  const [refused, setRefused] = useState<{ field: "phone" | "name"; value: string } | null>(null);
  const nameSame = refused?.field === "name" && draft.name.trim().toLowerCase() === refused.value;
  const phoneSame = refused?.field === "phone" && draft.phone === refused.value;
  const refuse = (field: "phone" | "name") => {
    setError(to("errors.sameBoth"));
    setRefused({ field, value: field === "phone" ? draft.phone : draft.name.trim().toLowerCase() });
    slide("personal");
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
      const made: PendingEntity = {
        entity: "landlord",
        name: titleCase(draft.name.trim()),
        sub: null,
        input: {
          kind: "landlord",
          landlord: detailsOf(draft),
          place: placeInput(place),
          morePlaces: morePlaces.map(placeInput),
          openingBalance: Number(balance) > 0 ? Number(balance) : null,
        },
        draft: { ...draft, place, morePlaces, balance } satisfies LandlordPopupDraft,
      };
      // (the debit's own: refused here, the fields starting again)
      if (same?.entity(made)) return refuse(draft.phone.trim() !== "" ? "phone" : "name");
      onDraft(made);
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
  const phoneBad = !!show("phone", "personal") || phoneStartsBad(draft.phone) || phoneSame;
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
                        {phoneSame ? to("errors.sameBoth") : phoneBad && draft.phone ? t("phoneBad") : t("phoneHint")}
                      </Hint>
                    </Field>
                  </div>

                  {/* one of ours with that phone: them instead (or another phone) */}
                  {matched ? (
                    <MatchBox
                      ledger={matched}
                      onUse={() => {
                        if (same?.ledger(matched.id)) return refuse("phone");
                        onUse(matched.id);
                        onClose();
                      }}
                      onChangePhone={() => set({ phone: "" })}
                    />
                  ) : null}
                  {/* (Use them on the debit's own: why not, here, as the footer is hidden) */}
                  {matched && error && <FieldMessage className="mt-0">{error}</FieldMessage>}
                  {matched ? null : (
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
                              aria-invalid={show("name", "personal") || nameSame || undefined}
                              className={input(show("name", "personal") || nameSame)}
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
                  <RentDetailsFields place={place} onChange={setPlace} bad={rentBad} tried={tried.rent} today={today} />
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
                  {/* a new one: the rent owed to them on 1 April */}
                  {!landlordId && (
                    <div className="grid grid-cols-1 items-start gap-x-6 gap-y-3 @md:grid-cols-2">
                      <Field label={tp("balance")}>
                        <RupeeBox
                          value={balance}
                          onChange={(v) => {
                            setError(null);
                            setBalance(v);
                          }}
                          bad={false}
                        />
                      </Field>
                    </div>
                  )}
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

