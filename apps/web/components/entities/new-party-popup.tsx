"use client";

import { ChevronLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { SubmitButton } from "~/components/ui/card-form";
import { ConfirmDialog } from "~/components/ui/confirm-dialog";
import { FieldMessage } from "~/components/ui/field-message";
import { Sheet } from "~/components/ui/sheet";
import { toast } from "~/components/ui/toast";
import { useParty, usePartyActions, usePartyOwners, useSameNameCheck } from "~/providers/accounts";
import { useSettings } from "~/providers/settings";
import { usePlaceOfBusiness } from "~/providers/stock";
import { PHONE_PATTERN } from "@repo/trpc/client";

import {
  draftFrom,
  draftInput,
  blank,
  draftProblems,
  emptyAddress,
  emptyDraft,
  CommissionField,
  EmploymentFields,
  Field,
  employmentProblems,
  FieldRows,
  PaidBeforeFields,
  PanField,
  PartyFields,
  type PartyDraft,
  SECTION_TITLE,
  tdsOver,
} from "../account/party/party-fields";
import { partyLabel } from "../account/party/party-kinds";
import { errorKey } from "../account/party/party-sheet";
import { useSameNameConfirm } from "../account/party/same-name";
import { PartyFace } from "../transaction/pickers/party-finder";
import { chip } from "../transaction/receipt/shared";
import { RupeeBox } from "../transaction/other/party-detail-form";
import { addressFromPlace } from "./business-address";
import { PartyActiveField } from "./party-active-field";

type Owner = NonNullable<ReturnType<typeof usePartyOwners>["phoneOwner"]>;

// who the popup adds
export type NewRole = "employee" | "agent";

// what's still wrong in each part: personal details (phone, name, short name), the address (needed: `strict`), then
// the last part: an employee's employment details (joined on, salary, pay day, PAN), an agent's other details
// (commission %, PAN, TDS taken within what was paid)
function personalOk(d: PartyDraft) {
  const { pan: _pan, ...party } = draftProblems(d).party;
  return Object.values(party).every((bad) => !bad);
}
const addressOk = (d: PartyDraft) =>
  draftProblems(d, true).addresses.every((a) => !a || Object.values(a).every((bad) => !bad));
const secondOk = (d: PartyDraft, asksTds: boolean) =>
  !draftProblems(d).party.pan &&
  Object.values(employmentProblems(d)).every((bad) => !bad) &&
  !(asksTds && tdsOver(d));

// + Add employee and + Add agent on Entities → Parties, as a popup card in three parts: personal details (phone, name,
// short name), Next; address details (one address, needed; an agent's with its GSTIN), Next; then an employee's employment details (joined on, salary
// per month, pay day, PAN) or an agent's other details (commission %, PAN, and with TDS on, paid so far this year and the TDS taken),
// Save. The same name in the same town is asked about on the address's Next; a phone another party has offers Use them,
// which fills these boxes with that party's details and goes on to the address (Save then makes it this type in place of its old one); nothing is
// saved until Save
export function NewPartyPopup({ role, open, onClose }: { role: NewRole | null; open: boolean; onClose: () => void }) {
  const kind: NewRole = role ?? "employee";
  const t = useTranslations("accounts.party.form");
  const td = useTranslations("dues.oldDuePopup");
  const tc = useTranslations("transactions.chat");
  const tp = useTranslations("transactions.payment.form");
  const tu = useTranslations("parties.useThemConfirm");
  const tParties = useTranslations("parties");
  const { create, update, setActive, refreshAccounts } = usePartyActions();
  const sameName = useSameNameConfirm();
  const ownersCheck = useSameNameCheck();
  const [draft, setDraft] = useState<PartyDraft>(() => ({ ...emptyDraft(), types: [kind] }));
  const [step, setStep] = useState<"personal" | "address" | "second">("personal");
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // each time it opens, a fresh form on the first part
  useEffect(() => {
    if (!open) return;
    setDraft({ ...emptyDraft(), types: [kind] });
    setStep("personal");
    setTried(false);
    setError(null);
    setRefusedBy(null);
    setBorrowed(null);
    setConfirming(null);
    setKeepActive(true);
    setActiveError(null);
    filledFor.current = null;
  }, [open]);

  // an existing party picked with Use them: its details fill the boxes, then the second part is asked, and Save makes
  // it this type in place of the one it had (its other details, such as email and UPI IDs, stay as saved)
  const [borrowed, setBorrowed] = useState<Owner | null>(null);
  // a borrowed party's active switch, on by default (an inactive one is made active on Save)
  const [keepActive, setKeepActive] = useState(true);
  // why the switch was refused on Save, shown under it too
  const [activeError, setActiveError] = useState<string | null>(null);
  // Use them tapped on someone of another type: asked first whether to go ahead
  const [confirming, setConfirming] = useState<Owner | null>(null);
  const read = useParty(borrowed?.partyId ?? "", !!borrowed);
  // filled once per pick, so a live refresh never overwrites what's typed after
  const filledFor = useRef<string | null>(null);
  const [otherAddresses, setOtherAddresses] = useState<PartyDraft["addresses"]>([]);
  useEffect(() => {
    if (!borrowed || !read.party || read.party.id !== borrowed.partyId || filledFor.current === borrowed.partyId) return;
    filledFor.current = borrowed.partyId;
    const from = draftFrom(read.party);
    // only the billing (default) address shows, as this form has one; the rest are kept as saved
    setOtherAddresses(from.addresses.slice(1));
    // they become this type, their old type gone (a customer taken on as an employee is an employee now)
    // (one with no address saved gets an empty one to fill in: it's needed)
    setDraft({ ...from, addresses: from.addresses.length > 0 ? from.addresses.slice(0, 1) : [emptyAddress(true)], types: [kind] });
    setTried(false);
    setStep("address");
  }, [borrowed, read.party]);
  // it couldn't be read: let go of it and say so under the button
  useEffect(() => {
    if (!borrowed || !read.loadFailed) return;
    setBorrowed(null);
    setError(t("errors.network"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [borrowed, read.loadFailed]);

  // a new employee's address starts as the business address on Settings, while nothing's typed in it (a party picked with
  // Use them keeps theirs)
  const { place } = usePlaceOfBusiness(open && kind === "employee");
  useEffect(() => {
    if (!open || !place || kind !== "employee" || borrowed) return;
    setDraft((d) => (d.addresses.length === 1 && blank(d.addresses[0]!) ? { ...d, addresses: [addressFromPlace(place, d.addresses[0]!)] } : d));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when it opens, the address arrives, or Use them lets go
  }, [open, place, borrowed]);

  // an agent's paid so far and TDS taken: only while TDS is on, and only for an agent alone (as the party form asks)
  const taxes = useSettings(open && kind === "agent");
  const asksTds = kind === "agent" && draft.types.every((r) => r === "agent") && !!taxes.settings?.taxAudit;
  // an employee's Balance, the opening balance on 1 April: plus, we owe them; a minus, they owe us (a new one only; a
  // party picked with Use them keeps theirs)
  const openingBalance = () => {
    const signed = kind === "employee" ? Number(draft.paidBefore) : 0;
    return signed === 0 ? {} : { openingBalance: { amount: Math.abs(signed), side: signed > 0 ? ("credit" as const) : ("debit" as const) } };
  };
  const paidBefore = () =>
    asksTds ? { paidBefore: { balance: Number(draft.paidBefore), tds: Number(draft.tdsBefore) } } : {};

  // who already has this phone (once whole): the phone goes red with why at once, and Next won't move on
  const { phoneOwner } = usePartyOwners(PHONE_PATTERN.test(draft.phone) ? draft.phone : "", "", borrowed?.partyId ?? null);
  // the owner the fresh check on Next found, if the live one hadn't answered yet
  const [refusedBy, setRefusedBy] = useState<Owner | null>(null);
  const owner = phoneOwner ?? refusedBy;
  const phoneTaken = !!owner;

  const change = (patch: Partial<PartyDraft>) => {
    setError(null);
    if (patch.phone !== undefined) setRefusedBy(null);
    // a new phone lets go of a borrowed party: a fresh form with just that phone, so nothing of theirs is saved as new
    if (borrowed && patch.phone !== undefined) {
      setBorrowed(null);
      filledFor.current = null;
      return setDraft({ ...emptyDraft(), types: [kind], phone: patch.phone });
    }
    setDraft((d) => ({ ...d, ...patch }));
  };

  // Next: on to the address once personal details are right, then on to the last part once the address is (the same
  // name in the same town asked first); Save: adds them, then closes
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (step === "personal") {
      if (!personalOk(draft) || phoneTaken) return setTried(true);
      // asked fresh, so a phone or short name another party has never gets past (the live check may not have answered)
      try {
        const owners = await ownersCheck({ phone: draft.phone, shortName: draft.shortName.trim(), exceptId: borrowed?.partyId ?? null });
        if (owners.phoneOwner || owners.shortNameOwner) {
          if (owners.phoneOwner) setRefusedBy(owners.phoneOwner);
          if (owners.shortNameOwner) setDraft((d) => ({ ...d, shortNameTaken: true }));
          return setTried(true);
        }
      } catch (err) {
        return setError(t(`errors.${errorKey(err)}`));
      }
      setTried(false);
      return setStep("address");
    }
    if (step === "address") {
      if (!addressOk(draft)) return setTried(true);
      const sure = await sameName.confirm(draft, borrowed?.partyId ?? null);
      if (!sure) return;
      setDraft(sure);
      setTried(false);
      return setStep("second");
    }
    if (!secondOk(draft, asksTds)) return setTried(true);
    try {
      const saved = borrowed
        ? await update.mutateAsync({
            id: borrowed.partyId,
            ...draftInput({ ...draft, addresses: [...draft.addresses, ...otherAddresses] }),
            ...paidBefore(),
          })
        : await create.mutateAsync({ ...draftInput(draft), ...paidBefore(), ...openingBalance() });
      // a borrowed party's active switch: saved after its details (made inactive only with nothing owed either way)
      if (borrowed && saved.isActive !== keepActive) {
        try {
          await setActive.mutateAsync({ id: borrowed.partyId, isActive: keepActive });
        } catch (err) {
          // their details are saved; only the switch was refused (something still owed, or pending orders)
          const code = (err as { data?: { code?: string } })?.data?.code;
          refreshAccounts();
          const why = tParties(code === "PRECONDITION_FAILED" ? "errors.hasBalance" : code === "CONFLICT" ? "errors.hasOrders" : "errors.failed");
          // their details are saved; the switch goes back to how it was
          setKeepActive(saved.isActive);
          setActiveError(why);
          return setError(why);
        }
      }
      toast.success(t(borrowed ? "toast.saved" : "toast.added", { name: partyLabel(saved) }));
      refreshAccounts();
      onClose();
    } catch (err) {
      setError(t(`errors.${errorKey(err)}`));
    }
  }
  const missing =
    tried &&
    !(step === "personal" ? personalOk(draft) && !phoneTaken : step === "address" ? addressOk(draft) : secondOk(draft, asksTds));

  return (
    <>
      <Sheet popup open={open} title={t(`addTitle.${kind}`)} closeLabel={td("close")} onClose={onClose}>
        <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-5 py-5">
            {step === "personal" ? (
              // personal details: phone on top, then name and short name (no email, PAN or photo)
              <PartyFields
                part="personal"
                draft={draft}
                onChange={change}
                tried={tried}
                onAddressesOpen={() => setTried(false)}
                // a borrowed party's own short name isn't taken by itself
                partyId={borrowed?.partyId ?? null}
                rows
                phoneFirst
                asksPan={false}
                asksRemarks={false}
                phoneWrong={phoneTaken ? t("errors.phoneTaken") : null}
                // a phone another party has: only the phone, then who has it
                onlyPhone={phoneTaken}
                belowPhone={
                  owner && (
                    // whose number it is: change the phone (cleared), or use them (the popup closes)
                    <div className="flex flex-col gap-3 rounded-control border border-chestnut/40 bg-chestnut/4 p-3">
                      <span className="text-xs font-semibold">{tc("q.phoneMatch")}</span>
                      <PartyFace
                        name={owner.name}
                        shortName={owner.shortName}
                        types={owner.types}
                        phone={owner.phone}
                        city={owner.city}
                      />
                      <div className="flex flex-wrap gap-2">
                        {/* already of this type: nothing to add, so the popup closes; anyone else: asked first */}
                        <button
                          type="button"
                          onClick={() => (owner.types.includes(kind) ? onClose() : setConfirming(owner))}
                          className={chip(true)}
                        >
                          {tp("useThem")}
                        </button>
                        <button type="button" onClick={() => change({ phone: "" })} className={chip(false)}>
                          {tc("changePhone")}
                        </button>
                      </div>
                    </div>
                  )
                }
                photo={false}
              />
            ) : (
              <div className="flex flex-col gap-4">
                {/* back one part, as typed */}
                <button
                  type="button"
                  onClick={() => {
                    setTried(false);
                    setStep(step === "second" ? "address" : "personal");
                  }}
                  className="flex min-h-12 w-full items-center gap-1.5 border-b border-chestnut/15 text-left text-sm font-semibold"
                >
                  <ChevronLeft className="size-5 shrink-0" aria-hidden />
                  {td("back")}
                </button>

                {/* address details: one address, needed in full (an employee's starts as the business address); an agent may
                    charge GST on brokerage, so theirs asks a GSTIN, an employee's never */}
                {step === "address" && (
                  <PartyFields
                    part="addresses"
                    draft={draft}
                    onChange={change}
                    tried={tried}
                    onAddressesOpen={() => setTried(false)}
                    partyId={borrowed?.partyId ?? null}
                    rows
                    oneAddress
                    strict
                    addressTitle={t("address")}
                    asksGstin={kind === "agent"}
                    asksRemarks={false}
                    photo={false}
                  />
                )}

                {/* the last part: an employee's employment details (joined on, salary per month, pay day, then PAN), an
                    agent's other details (commission %, PAN, then paid so far and TDS taken when TDS applies) */}
                {step === "second" && (
                  <section className="@container flex flex-col gap-3">
                    <h3 className={SECTION_TITLE}>{t(kind === "employee" ? "employment" : "otherDetails")}</h3>
                    <FieldRows>
                      {kind === "employee" && <EmploymentFields draft={draft} onChange={change} tried={tried} />}
                      {/* a new employee's Balance on 1 April: a minus puts it the other way */}
                      {kind === "employee" && !borrowed && (
                        <div className="grid grid-cols-1 items-start gap-x-6 @md:grid-cols-2">
                          <Field label={t("balance")}>
                            <RupeeBox value={draft.paidBefore} onChange={(paidBefore) => change({ paidBefore })} bad={false} negative />
                          </Field>
                        </div>
                      )}
                      {/* an agent's commission first */}
                      {kind === "agent" && (
                        <div className="grid grid-cols-1 items-start gap-x-6 @md:grid-cols-2">
                          <CommissionField draft={draft} onChange={change} />
                        </div>
                      )}
                      <div className="grid grid-cols-1 items-start gap-x-6 @md:grid-cols-2">
                        <PanField draft={draft} onChange={change} bad={tried && draftProblems(draft).party.pan} />
                      </div>
                      {asksTds && <PaidBeforeFields draft={draft} onChange={change} asksTds />}
                      {/* a party picked with Use them: whether they're active, on unless switched off (as a godown's edit) */}
                      {borrowed && (
                        <div className="grid grid-cols-1 items-start gap-x-6 @md:grid-cols-2">
                          <PartyActiveField
                            on={keepActive}
                            onFlip={(on) => {
                              setError(null);
                              setActiveError(null);
                              setKeepActive(on);
                            }}
                            error={activeError}
                          />
                        </div>
                      )}
                    </FieldRows>
                  </section>
                )}
              </div>
            )}
          </div>

          {/* Next (Save on the last part), and what's missing or went wrong under it */}
          <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
            <SubmitButton busy={create.isPending || update.isPending || setActive.isPending || (!!borrowed && !read.party)}>{step === "second" ? t(kind === "employee" ? "saveEmployee" : "saveAgent") : td("next")}</SubmitButton>
            {missing && <FieldMessage className="mt-0">{tc("oldLoanFill")}</FieldMessage>}
            {error && <FieldMessage className="mt-0">{error}</FieldMessage>}
          </footer>
        </form>
      </Sheet>
      {/* the questions asked above the popup, put after it on the page (it sits at the end of the page too) so they
          show on top: Use them on someone of another type, and the same name in the same town */}
      {(confirming || sameName.dialog) &&
        createPortal(
          <>
            {/* above the popup: Use them on someone of another type, asked before their details fill the boxes */}
            <ConfirmDialog
              open={!!confirming}
              tone="plain"
              title={tu("title", { name: confirming ? partyLabel(confirming) : "", role: kind })}
              body={tu("body", {
                role: kind,
                types: confirming?.types.length
                  ? confirming.types.map((r) => t(`types.${r}`)).join(", ")
                  : t("types.none"),
              })}
              confirmLabel={tu("yes")}
              cancelLabel={tu("no")}
              busy={false}
              onConfirm={() => {
                setBorrowed(confirming);
                setConfirming(null);
              }}
              onCancel={() => setConfirming(null)}
            />
            {/* above the popup: the same name in the same town, asked before moving on */}
            {sameName.dialog}
          </>,
          document.body,
        )}
    </>
  );
}
