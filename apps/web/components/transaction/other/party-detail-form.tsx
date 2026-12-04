"use client";

import { ChevronLeft, IdCard, IndianRupee } from "lucide-react";
import { useTranslations } from "next-intl";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { fieldClass, SubmitButton } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { Spinner } from "~/components/ui/icons/spinner";
import { NumberInput } from "~/components/ui/number-input";
import { Sheet } from "~/components/ui/sheet";
import { toast } from "~/components/ui/toast";
import { rupees, titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";
import { useParty, usePartyActions } from "~/providers/accounts";
import { useSettings } from "~/providers/settings";

import {
  type AddressDraft,
  AddressFields,
  draftFrom,
  draftInput,
  draftProblems,
  emptyAddress,
  emptyDraft,
  Field,
  FieldRows,
  PartyFields,
  type PartyDraft,
  SECTION_TITLE,
  tdsOver,
  upiKey,
} from "../../account/party/party-fields";
import { partyLabel } from "../../account/party/party-kinds";
import { useSameNameConfirm } from "../../account/party/same-name";
import { usePhoneMatches } from "../pickers/party-finder";
import { MatchBox } from "../shared/customer-stage";
import { type PendingEdit, type PendingEntity, type SameAsOther } from "./pending-entity";
import { RequiredMark } from "~/components/ui/required-mark";
import { chip, fieldRow } from "../shared/form-basics";

// a new one's form as typed, with what's between us on 1 April: the amount, and whether they owe us or we owe them
export type PartyPopupDraft = PartyDraft & { balance?: string; balanceSide?: "debit" | "credit" | null };

// the three parts, side by side, one showing at a time (an individual lender's loan has its own popup, after it)
const STEPS = ["personal", "address", "other"] as const;
type Step = (typeof STEPS)[number];

// a party's remarks: up to 500 (parties.remarks); a UPI ID up to 255 (party_upi_ids)
const REMARKS_MAX = 500;
const UPI_MAX = 255;

// a small transporter's TDS on transport: 20% without a PAN, none with it (section 194C(6), as expenseTdsRate)
const NO_PAN_TDS = 20;
const SMALL_TRANSPORTER_TDS = 0;

// an Others entry's party, as a popup over the page (as a product's details card): no type and no photo. Three parts
// side by side that slide across as a product's Godowns does, Next at the bottom moving on once that part is right:
// Personal details (the phone, optional: one of ours with it shows them instead, Use them or Change phone, as a
// payment's new supplier; the full name, needed; short name; PAN), then Address details (the billing address with its
// GSTIN, needed), then Other details (a transporter's 10 or fewer trucks; UPI ID; paid so far this year and the TDS already taken while TDS is on; remarks) with
// Save party. After the first part the full name takes the title's place, and each later part starts with a ‹ row
// back. Saved, `onSaved` gets the party's id (its ledger is then picked); Use them gets the ledger already there. Edit
// on a picked party opens the same popup with their details (`partyId`). Nothing is saved here when the form takes it:
// a new one goes back by `onDraft` to be made with the entry, a picked one's changes by `onEditDraft` to be saved with
// it (`pending`: either as typed before)
export function PartyDetailForm({
  partyId,
  pending,
  transporter,
  owes = false,
  onClose,
  onSaved,
  onDraft,
  onEditDraft,
  onUse,
  same,
}: {
  // the credit's: never the debit's own (refused in the popup, its fields started again)
  same?: SameAsOther;
  partyId?: string;
  pending?: PartyPopupDraft;
  transporter: boolean;
  // a bad debt's new party (one from before the app): what they owed us on 1 April is asked, always "They owe us"
  owes?: boolean;
  onClose: () => void;
  onSaved: (partyId: string) => void;
  onDraft?: (made: PendingEntity) => void;
  // (an edit of the entry: false when the change isn't wanted, the popup staying open)
  onEditDraft?: (edited: PendingEdit) => boolean | Promise<boolean>;
  onUse: (ledgerId: string) => void;
}) {
  const t = useTranslations("accounts.party.form");
  const tp = useTranslations("transactions.other.partyForm");
  const read = useParty(partyId ?? "", !!partyId);
  const party = partyId ? read.party : null;
  const title = tp(transporter ? "transporter" : "party");

  // editing: their details first (the popup waits for them)
  if (partyId && !party)
    return (
      <Sheet popup open title={title} closeLabel={t("close")} onClose={onClose}>
        <p className="flex justify-center py-16 text-chestnut/70">
          <Spinner />
        </p>
      </Sheet>
    );
  return (
    <PartyDetailBody
      same={same}
      title={title}
      party={party ?? null}
      pending={pending}
      transporter={party ? party.transportDeclaration : transporter}
      owes={!partyId && owes}
      onClose={onClose}
      onSaved={onSaved}
      onDraft={partyId ? undefined : onDraft}
      onEditDraft={partyId ? onEditDraft : undefined}
      onUse={onUse}
    />
  );
}

// the popup's form: a new one (`party` null) or one being edited, started once from their saved details
function PartyDetailBody({
  title,
  party,
  pending,
  transporter,
  owes,
  onClose,
  onSaved,
  onDraft,
  onEditDraft,
  onUse,
  same,
}: {
  same?: SameAsOther;
  owes: boolean;
  title: string;
  party: NonNullable<ReturnType<typeof useParty>["party"]> | null;
  pending?: PartyPopupDraft;
  transporter: boolean;
  onClose: () => void;
  onSaved: (partyId: string) => void;
  onDraft?: (made: PendingEntity) => void;
  // (an edit of the entry: false when the change isn't wanted, the popup staying open)
  onEditDraft?: (edited: PendingEdit) => boolean | Promise<boolean>;
  onUse: (ledgerId: string) => void;
}) {
  const t = useTranslations("accounts.party.form");
  const tp = useTranslations("transactions.other.partyForm");
  const to = useTranslations("transactions.other");
  const sameName = useSameNameConfirm();
  const { create, update, refreshAccounts } = usePartyActions();
  // one being edited starts from their details, with a blank billing address when they have none
  const [draft, setDraft] = useState<PartyDraft>(() => {
    const d = pending ?? (party ? draftFrom(party) : { ...emptyDraft(), types: [] });
    return d.addresses.length > 0 ? d : { ...d, addresses: [emptyAddress(true)] };
  });
  const set = (patch: Partial<PartyDraft>) => {
    setError(null);
    setDraft((d) => ({ ...d, ...patch }));
  };
  const [error, setError] = useState<string | null>(null);
  // what's between us on 1 April, and which way (asked once an amount is typed; nothing picked for you): a new one's as
  // typed, one being edited starts from what's saved. It changes only while it's their only entry (`balanceLocked`:
  // then it's shown, not asked)
  const saved = party?.openingBalance ?? null;
  const [balance, setBalance] = useState(pending?.balance ?? (saved ? String(saved.amount) : ""));
  // (a bad debt's new party: always "They owe us")
  const [balanceSide, setBalanceSide] = useState<"debit" | "credit" | null>(owes ? "debit" : (pending?.balanceSide ?? saved?.side ?? null));
  // (a bad debt's new party with no balance typed: Save asks for it, the box red)
  const [owedMissing, setOwedMissing] = useState(false);
  const balanceLocked = !!party?.hasEntries;
  const hasBalance = !balanceLocked && Number(balance) > 0;
  const sideMissing = hasBalance && balanceSide === null;
  // an edit's balance, when it's not what's saved: null takes it off
  const balanceChanged =
    !!party && !balanceLocked && (hasBalance ? !saved || saved.amount !== Number(balance) || saved.side !== balanceSide : !!saved);

  // the part showing, and the parts Next or Save was tapped on (their mistakes then show in red)
  const steps: Step[] = [...STEPS];
  const [step, setStep] = useState<Step>("personal");
  const [tried, setTried] = useState<Record<Step, boolean>>({ personal: false, address: false, other: false });
  const at = steps.indexOf(step);
  const last = steps[steps.length - 1]!;

  // one of ours with the phone typed (never the one being edited)
  const matched = usePhoneMatches(draft.phone, "customer").find((l) => l.id !== party?.ledgerId) ?? null;

  // paid so far and the TDS already taken: only while TDS is on (someone paid for work, as Entities asks it)
  const taxes = useSettings(true);
  const asksTds = !!taxes.settings?.taxAudit;
  const tdsBad = asksTds && tdsOver(draft);

  // the billing address: the first one (any others a party already has are kept as saved)
  const billing = draft.addresses[0]!;
  const setBilling = (patch: Partial<AddressDraft>) =>
    set({ addresses: draft.addresses.map((a, i) => (i === 0 ? { ...a, ...patch } : a)) });

  // whether each part is right: the personal details, the billing address complete, the TDS within what was paid
  const problems = draftProblems(draft, true, true);
  const right: Record<Step, boolean> = {
    personal: !matched && Object.entries(problems.party).every(([field, bad]) => field === "upi" || (transporter && field === "pan") || !bad),
    address: !problems.addresses[0] || Object.values(problems.addresses[0]).every((bad) => !bad),
    other: !tdsBad && !problems.party.upi && !(transporter && problems.party.pan) && !sideMissing,
  };

  // a transporter's PAN: asked below the trucks box (it may have none); red once Save was tried on a wrong one
  const panWrong = transporter && tried.other && problems.party.pan;

  // the UPI ID they're paid on (one): the first, typed straight in; red once Save was tried on a wrong one
  const upi = draft.upiIds[0]?.upiId ?? "";
  const setUpi = (upiId: string) => set({ upiIds: upiId === "" ? [] : [{ key: draft.upiIds[0]?.key ?? upiKey(), upiId }] });
  const upiWrong = tried.other && problems.party.upi;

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
    setTimeout(() => backRefs.current[steps.indexOf(to)]?.focus({ preventScroll: true, focusVisible: false } as FocusOptions), 320);
  };

  // the debit's own (the credit's popup): said above Next, back on Personal details with everything kept as typed.
  // Matched by phone: the phone red, why under it; otherwise the full name red (each until it's changed)
  const [refused, setRefused] = useState<{ field: "phone" | "name"; value: string } | null>(null);
  const refuse = (field: "phone" | "name") => {
    setError(to("errors.sameBoth"));
    setRefused({ field, value: field === "phone" ? draft.phone : draft.name.trim().toLowerCase() });
    slide("personal");
  };
  const phoneRefused = refused?.field === "phone" && draft.phone === refused.value;
  const nameRefused = refused?.field === "name" && draft.name.trim().toLowerCase() === refused.value;
  // Next: on to the next part once this one is right; Save party on the last
  async function next(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setTried((all) => ({ ...all, [step]: true }));
    if (!right[step]) return;
    if (step !== last) return slide(steps[at + 1]!);
    // (every part right before it's saved)
    const wrongPart = steps.find((s) => !right[s]);
    if (wrongPart) {
      setTried((all) => ({ ...all, [wrongPart]: true }));
      return slide(wrongPart);
    }
    // a bad debt's new party: what they owed us on 1 April, asked when it isn't typed
    if (owes && !hasBalance) {
      setOwedMissing(true);
      setError(to("errors.badDebtBalance"));
      return slide("other");
    }
    // the same name in the same town: asked for a new one, and for one being edited only when its name or town changed
    const cityOf = (d: PartyDraft) => ((d.addresses.find((x) => x.isDefault) ?? d.addresses[0])?.city ?? "").trim().toLowerCase();
    const before = party ? draftFrom(party) : null;
    const sameAsSaved = !!before && before.name.trim().toLowerCase() === draft.name.trim().toLowerCase() && cityOf(before) === cityOf(draft);
    // (a phone or short name added there goes into the save and the form; Use them picks the saved one instead)
    const sure = sameAsSaved
      ? draft
      : await sameName.confirm(draft, party?.id ?? null, {
          // (any party, transporter or individual lender saved with this name and town, a phone or not)
          everyMatch: true,
          onUse: (ledger) => {
            if (same?.ledger(ledger.id)) return refuse("name");
            onUse(ledger.id);
            onClose();
          },
        });
    if (!sure) return;
    setDraft(sure);
    try {
      // a new one has no type; one being edited keeps theirs
      const details = {
        ...draftInput({ ...sure, types: party ? sure.types : [], transportDeclaration: transporter && sure.transportDeclaration }),
        ...(asksTds ? { paidBefore: { paid: Number(sure.paidBefore), tds: Number(sure.tdsBefore) } } : {}),
      };
      // a new one: handed back as typed, made only with the entry
      if (onDraft) {
        const made: PendingEntity = {
          entity: transporter ? "transporter" : "party",
          name: titleCase(sure.name.trim()),
          sub: null,
          input: { kind: "party", party: details, openingBalance: hasBalance ? { amount: Number(balance), side: balanceSide! } : null },
          draft: { ...sure, balance, balanceSide } satisfies PartyPopupDraft,
        };
        // (the debit's own: refused here, the fields starting again)
        if (same?.entity(made)) return refuse(sure.phone.trim() !== "" ? "phone" : "name");
        onDraft(made);
        return onClose();
      }
      // a picked one's changes: handed back as typed, saved only with the entry
      if (onEditDraft && party) {
        const kept = await onEditDraft({
          entity: transporter ? "transporter" : "party",
          name: titleCase(sure.name.trim()),
          sub: null,
          input: {
            kind: "party",
            party: { id: party.id, ...details },
            ...(balanceChanged ? { openingBalance: hasBalance ? { amount: Number(balance), side: balanceSide! } : null } : {}),
          },
          draft: { ...sure, balance, balanceSide } satisfies PartyPopupDraft,
        });
        if (!kept) return;
        return onClose();
      }
      const saved = party ? await update.mutateAsync({ id: party.id, ...details }) : await create.mutateAsync(details);
      toast.success(t(party ? "toast.saved" : "toast.added", { name: partyLabel(saved) }));
      refreshAccounts();
      onSaved(saved.id);
      onClose();
    } catch {
      setError(t("errors.failed"));
    }
  }

  // a later part's first row: ‹ and the part before, as the Godowns pane's back row
  const backRow = (i: number) => (
    <button
      ref={(el) => {
        backRefs.current[i] = el;
      }}
      type="button"
      onClick={() => slide(steps[i - 1]!)}
      className="flex min-h-12 w-full items-center gap-1.5 border-b border-chestnut/15 text-left text-sm font-semibold"
    >
      <ChevronLeft className="size-5 shrink-0" aria-hidden />
      {tp(steps[i - 1] as (typeof STEPS)[number])}
    </button>
  );

  return (
    <>
      {/* after the first part, the full name in the title's place */}
      <Sheet
        popup
        open
        title={step === "personal" || draft.name.trim() === "" ? title : titleCase(draft.name.trim())}
        closeLabel={t("close")}
        onClose={onClose}
      >
        <form onSubmit={(e) => void next(e)} noValidate className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
            {/* the three parts side by side, sliding across */}
            <div className="overflow-hidden transition-[height] duration-300 motion-reduce:transition-none" style={{ height }}>
              <div
                className="flex items-start transition-transform duration-300 ease-out motion-reduce:transition-none"
                style={{ width: `${steps.length * 100}%`, transform: `translateX(-${(at * 100) / steps.length}%)` }}
              >
                {/* Personal details: phone, full name, short name, PAN */}
                <div
                  ref={(el) => {
                    paneRefs.current[0] = el;
                  }}
                  inert={step !== "personal"}
                  className="flex min-w-0 flex-1 basis-0 flex-col gap-3 px-5 py-5"
                >
                  <PartyFields
                    draft={draft}
                    onChange={set}
                    tried={tried.personal}
                    rows
                    phoneFirst
                    micBeside
                    phoneOptional
                    nameWrong={nameRefused}
                    phoneWrong={phoneRefused ? to("errors.sameBoth") : null}
                    onlyPhone={!!matched}
                    belowPhone={
                      matched && (
                        <>
                        <MatchBox
                          ledger={matched}
                          onUse={() => {
                            if (same?.ledger(matched.id)) return refuse("phone");
                            onUse(matched.id);
                            onClose();
                          }}
                          onChangePhone={() => setDraft((d) => ({ ...d, phone: "" }))}
                        />
                        {/* (Use them on the debit's own: why not, here, as the footer is hidden) */}
                        {error && <FieldMessage className="mt-0">{error}</FieldMessage>}
                        </>
                      )
                    }
                    asksTypes={false}
                    photo={false}
                    asksEmail={false}
                    asksAddresses={false}
                    asksPan={!transporter}
                    transporter={false}
                    asksRemarks={false}
                  />
                </div>

                {/* Address details: the billing address with its GSTIN, needed */}
                <div
                  ref={(el) => {
                    paneRefs.current[1] = el;
                  }}
                  inert={step !== "address"}
                  className="flex min-w-0 flex-1 basis-0 flex-col gap-3 px-5 pb-5"
                >
                  {backRow(1)}
                  <h3 className={cn(SECTION_TITLE, "pt-2")}>{tp("address")}</h3>
                  <FieldRows>
                    <AddressFields
                      noHeader
                      micBeside
                      required
                      address={billing}
                      index={0}
                      count={1}
                      tried={tried.address}
                      onChange={setBilling}
                      onRestart={() => setTried((all) => ({ ...all, address: false }))}
                      onRemove={() => undefined}
                      onMakeDefault={() => undefined}
                    />
                  </FieldRows>
                </div>

                {/* Other details: a transporter's 10 or fewer trucks, paid so far this year and the TDS already taken (while TDS is on), then remarks */}
                <div
                  ref={(el) => {
                    paneRefs.current[2] = el;
                  }}
                  inert={step !== "other"}
                  className="@container flex min-w-0 flex-1 basis-0 flex-col gap-3 px-5 pb-5"
                >
                  {backRow(2)}
                  <h3 className={cn(SECTION_TITLE, "pt-2")}>{tp("other")}</h3>
                  <FieldRows>
                    {/* what's between us on 1 April, then which way once an amount is typed; shown as plain text once
                        they have other entries (it can't change then) */}
                    {balanceLocked && (
                      <div className="grid grid-cols-1 items-start gap-x-6 gap-y-3 @md:grid-cols-2">
                        <div className={fieldRow}>
                          <span>{tp("balance")}</span>
                          <span className="tabular flex min-h-11 items-center">{rupees(saved?.amount ?? 0)}</span>
                        </div>
                        {saved && (
                          <div className={fieldRow}>
                            <span>{tp("balanceSide")}</span>
                            <span className="flex min-h-11 items-center">{tp(saved.side === "debit" ? "theyOweUs" : "weOweThem")}</span>
                          </div>
                        )}
                      </div>
                    )}
                    {!balanceLocked && (
                      <div className="grid grid-cols-1 items-start gap-x-6 gap-y-3 @md:grid-cols-2">
                        <Field label={tp("balance")} required={owes} error={owedMissing && !hasBalance && to("errors.badDebtBalance")}>
                          <RupeeBox
                            value={balance}
                            onChange={(v) => {
                              setError(null);
                              setOwedMissing(false);
                              setBalance(v);
                            }}
                            bad={owedMissing && !hasBalance}
                          />
                        </Field>
                        {/* (a bad debt's new party: which way, fixed) */}
                        {owes && (
                          <div className={fieldRow}>
                            <span>{tp("balanceSide")}</span>
                            <span className="flex min-h-11 items-center">{tp("theyOweUs")}</span>
                          </div>
                        )}
                        {hasBalance && !owes && (
                          // (a row of its own, not a label: a tap beside the chips mustn't pick one)
                          <div role="group" aria-label={tp("balanceSide")} className={fieldRow}>
                            <span>
                              {tp("balanceSide")}
                              <RequiredMark />
                            </span>
                            <span className="flex flex-wrap gap-2">
                              {(["debit", "credit"] as const).map((s) => (
                                <button key={s} type="button" aria-pressed={balanceSide === s} onClick={() => setBalanceSide(s)} className={chip(balanceSide === s)}>
                                  {tp(s === "debit" ? "theyOweUs" : "weOweThem")}
                                </button>
                              ))}
                            </span>
                            {tried.other && sideMissing && <FieldMessage className="mt-0">{t("required")}</FieldMessage>}
                          </div>
                        )}
                      </div>
                    )}
                    {/* a transporter: owns 10 or fewer trucks (their PAN and a declaration in writing, so no TDS) */}
                    {transporter && (
                      <label className="flex min-h-11 items-start gap-3 text-sm">
                        <input
                          type="checkbox"
                          checked={draft.transportDeclaration}
                          onChange={(e) => set({ transportDeclaration: e.target.checked })}
                          className="mt-0.5 size-5 shrink-0 accent-chestnut"
                        />
                        <span>{t("transportDeclaration")}</span>
                      </label>
                    )}
                    {/* a transporter's PAN (optional); with the trucks box ticked and no PAN yet, what adding it saves */}
                    {transporter && (
                      <div className="grid grid-cols-1 items-start gap-x-6 gap-y-3 @md:grid-cols-2">
                        <Field
                          icon={IdCard}
                          label={t("pan")}
                          error={panWrong && t("panBad")}
                          hint={draft.transportDeclaration && draft.pan.trim() === "" && tp("panCutsTds", { from: NO_PAN_TDS, to: SMALL_TRANSPORTER_TDS })}
                        >
                          <input
                            value={draft.pan}
                            maxLength={10}
                            autoCapitalize="characters"
                            onChange={(e) => set({ pan: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })}
                            placeholder="ABCDE1234F"
                            aria-invalid={panWrong || undefined}
                            className={cn("tabular min-h-11 w-full min-w-0 px-3 text-base uppercase placeholder:text-chestnut/60 sm:w-56", fieldClass(panWrong))}
                          />
                        </Field>
                      </div>
                    )}
                    {asksTds && (
                      <div className="grid grid-cols-1 items-start gap-x-6 gap-y-3 @md:grid-cols-2">
                        <Field label={t("paidBefore")} hint={t("paidBeforeHint")}>
                          <RupeeBox value={draft.paidBefore} onChange={(paidBefore) => set({ paidBefore })} bad={false} />
                        </Field>
                        <Field label={t("tdsBefore")} error={tdsBad && t("tdsOver")}>
                          <RupeeBox value={draft.tdsBefore} onChange={(tdsBefore) => set({ tdsBefore })} bad={tdsBad} />
                        </Field>
                      </div>
                    )}
                    {/* the UPI ID they're paid on (one), typed straight in */}
                    <div className="grid grid-cols-1 items-start gap-x-6 gap-y-3 @md:grid-cols-2">
                      <Field label={t("upiIds")} error={upiWrong && t("upiBad")}>
                        <input
                          value={upi}
                          maxLength={UPI_MAX}
                          autoCapitalize="none"
                          onChange={(e) => setUpi(e.target.value.replace(/\s/g, "").toLowerCase())}
                          placeholder="name@bank"
                          aria-invalid={upiWrong || undefined}
                          className={cn("min-h-11 w-full min-w-0 px-3 text-base placeholder:text-chestnut/60", fieldClass(upiWrong))}
                        />
                      </Field>
                    </div>
                    <div className="grid grid-cols-1 items-start gap-x-6 gap-y-3 @md:grid-cols-2">
                      <Field label={t("remarks")}>
                        <textarea
                          value={draft.remarks}
                          maxLength={REMARKS_MAX}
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

          {/* Next (Save party on the last part), the one line saying what's missing under it */}
          {!(step === "personal" && matched) && (
            <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
              <SubmitButton busy={create.isPending || update.isPending}>{step === last ? tp("save") : tp("next")}</SubmitButton>
              {tried[step] && !right[step] && (
                <FieldMessage className="mt-0">
                  {t("errors.fill")}
                </FieldMessage>
              )}
              {error && <FieldMessage className="mt-0">{error}</FieldMessage>}
            </footer>
          )}
        </form>
      </Sheet>
      {/* above the popup: the same name in the same town, asked before saving (put at the page's end, after the
          popup, so it shows on top of it rather than hidden behind) */}
      {createPortal(sameName.dialog, document.body)}
    </>
  );
}

// an amount's box with ₹ inside it on the left, as an Others entry's Amount
function RupeeBox({ value, onChange, bad }: { value: string; onChange: (v: string) => void; bad: boolean }) {
  return (
    <div className="relative">
      <IndianRupee className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2" aria-hidden />
      <NumberInput
        value={value}
        decimals={2}
        onChange={onChange}
        aria-invalid={bad || undefined}
        className={cn("tabular min-h-11 w-full min-w-0 pl-10 pr-3 text-base", fieldClass(bad))}
      />
    </div>
  );
}
