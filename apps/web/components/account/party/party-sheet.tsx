"use client";

import { ChevronLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { SubmitButton } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { ActiveRow } from "~/components/ui/active-row";
import { Sheet } from "~/components/ui/sheet";
import { Spinner } from "~/components/ui/icons/spinner";
import { toast } from "~/components/ui/toast";
import { useParty, usePartyActions } from "~/providers/accounts";
import { useSettings } from "~/providers/settings";
import type { RouterOutputs } from "@repo/trpc/client";

import {
  draftFrom,
  draftInput,
  draftOk,
  draftProblems,
  emptyDraft,
  PartyFields,
  tdsOver,
  type PartyDraft,
  type PickedRole,
} from "./party-fields";
import { kindOf, partyLabel, type PartyType } from "./party-kinds";
import { useSameNameConfirm } from "./same-name";

type PartyModel = RouterOutputs["accounts"]["party"]["get"];

// what a failed save means, for the message under the form
export function errorKey(err: unknown) {
  const data = (err as { data?: { code?: string } })?.data;
  if (!data) return "network";
  // a clash is about the short name or a GSTIN; the server's message says which
  if (data.code === "CONFLICT") {
    const message = (err as { message?: string }).message ?? "";
    return message.startsWith("Phone")
      ? "phoneTaken"
      : message.startsWith("Short name")
        ? "shortNameTaken"
        : "gstinTaken";
  }
  if (data.code === "BAD_REQUEST") return "check";
  if (data.code === "NOT_FOUND") return "gone";
  return "failed";
}

// editing a party right where it was picked, not in a drawer: inside a form of its own that isn't one, so saving it never
// saves the form around it. Paid so far stays as saved. `onSaved` gets the party as it now is
// a party's changes kept by a form till its own save: the form as typed (to open Edit again with) and what's sent
export type HeldPartyEdit = { draft: PartyDraft; input: { id: string } & ReturnType<typeof draftInput> };

export function PartyEdit({
  partyId,
  onSaved,
  onCancel,
  asksTypes = true,
  rows = false,
  photo = !rows,
  newPartyLook = false,
  held = null,
  onHold,
  fixedPersonal = false,
  noShipping = false,
  stepped = false,
}: {
  // in two parts (an individual lender's popup): personal details with Next, then the address with Save
  stepped?: boolean;
  partyId: string;
  // a billing address only, no "Ship to a different address", none other shown (a loan's person)
  noShipping?: boolean;
  // the name and phone only shown, not changed (an arrival on a purchase order: the order's supplier)
  fixedPersonal?: boolean;
  onSaved: (party: PartyModel) => void;
  // changes kept by the form and saved only with it (a sale's customer): what was kept before, to start from, and
  // where Save hands them (nothing is saved here)
  held?: PartyDraft | null;
  onHold?: (kept: HeldPartyEdit) => void;
  onCancel: () => void;
  asksTypes?: boolean;
  // label left, box or dropdown right, as a payment's new supplier
  rows?: boolean;
  // the profile picture beside the personal details (Entities)
  photo?: boolean;
  // as a transaction's new party: the phone on top, the name and short name side by side, no email, the PAN set apart
  newPartyLook?: boolean;
}) {
  const t = useTranslations("accounts.party.form");
  const tc = useTranslations("transactions.chat");
  const sameName = useSameNameConfirm();
  const read = useParty(partyId);
  const { update, refreshAccounts, refreshPayments } = usePartyActions();
  const [draft, setDraft] = useState<PartyDraft | null>(null);
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // in two parts: which one is showing
  const [part, setPart] = useState<"personal" | "addresses">("personal");
  const td = useTranslations("dues.oldDuePopup");

  // starts from the saved details once, so a live refresh doesn't overwrite what's being typed
  useEffect(() => {
    if (read.party && !draft) setDraft(held ?? draftFrom(read.party));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when it first loads
  }, [read.party]);

  // Next on the personal part: once it's right (and the same name in the same town answered), on to the address
  async function next() {
    if (!draft) return;
    const p = draftProblems(draft).party;
    if (p.phone || p.name || p.shortName || p.email) return setTried(true);
    const sure = await sameName.confirm(draft, partyId);
    if (!sure) return;
    setDraft(sure);
    setTried(false);
    setError(null);
    setPart("addresses");
  }

  async function save() {
    if (!draft) return;
    setTried(true);
    setError(null);
    if (!draftOk(draft)) return;
    // the same name in the same town with no phone: a phone or short name added there goes into the save and the form
    const sure = await sameName.confirm(draft, partyId);
    if (!sure) return;
    setDraft(sure);
    // kept by the form: handed over as typed, saved with it
    // (nothing changed: it just closes)
    const same = (d: PartyDraft) => JSON.stringify(draftInput(d)) === JSON.stringify(draftInput(sure));
    if (onHold && !held && read.party && same(draftFrom(read.party))) return onCancel();
    if (onHold) return onHold({ draft: sure, input: { id: partyId, ...draftInput(sure) } });
    try {
      const saved = await update.mutateAsync({ id: partyId, ...draftInput(sure) });
      toast.success(t("toast.saved", { name: partyLabel(saved) }));
      refreshAccounts();
      refreshPayments();
      onSaved(saved);
    } catch (err) {
      setError(t(`errors.${errorKey(err)}`));
    }
  }

  if (!draft) {
    return (
      <p className="flex justify-center py-6 text-chestnut/70">
        <Spinner />
      </p>
    );
  }
  // the fields: all at once, or (in two parts) the part showing
  const fieldsOf = (only?: "personal" | "addresses") => (
      <PartyFields
        part={only}
        asksTypes={asksTypes}
        draft={draft}
        onAddressesOpen={() => setTried(false)}
        onChange={(patch) => {
          setError(null);
          setDraft((d) => (d ? { ...d, ...patch } : d));
        }}
        tried={tried}
        partyId={partyId}
        asksRemarks={false}
        asksPan={newPartyLook}
        phoneFirst={newPartyLook}
        rows={rows}
        photo={photo}
        fixedName={fixedPersonal}
        fixedPhone={fixedPersonal}
        noShipping={noShipping}
        // (a loan's person: their billing address only, any other saved one left as it is)
        billingOnly={noShipping}
      />
  );
  // in two parts: Back over the address, the part's fields, then Next (personal) or Save (address) on the right with
  // what's wrong under it
  if (stepped) {
    const personal = part === "personal";
    return (
      <div className="flex flex-col gap-4">
        {!personal && (
          <button
            type="button"
            onClick={() => {
              setTried(false);
              setPart("personal");
            }}
            className="flex min-h-12 w-full items-center gap-1.5 border-b border-chestnut/15 text-left text-sm font-semibold"
          >
            <ChevronLeft className="size-5 shrink-0" aria-hidden />
            {td("back")}
          </button>
        )}
        {fieldsOf(part)}
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            data-recheck
            onClick={() => void (personal ? next() : save())}
            disabled={update.isPending}
            aria-busy={update.isPending}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-control bg-chestnut px-5 text-sm font-semibold text-ivory disabled:opacity-60"
          >
            {update.isPending && <Spinner className="size-4" />} {personal ? td("next") : t("saveDetails")}
          </button>
        </div>
        {tried && (personal || !draftOk(draft)) && <FieldMessage className="mt-0 justify-end text-right">{t("errors.fill")}</FieldMessage>}
        {error && <FieldMessage className="mt-0 justify-end text-right">{error}</FieldMessage>}
        {sameName.dialog}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {fieldsOf()}
      {tried && !draftOk(draft) && <FieldMessage className="mt-0">{t("errors.fill")}</FieldMessage>}
      {error && <FieldMessage className="mt-0">{error}</FieldMessage>}
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
        <button
          type="button"
          onClick={onCancel}
          className="min-h-11 rounded-control border border-chestnut/50 px-5 text-sm font-semibold hover:border-chestnut"
        >
          {tc("oldLoanCancel")}
        </button>
        <button
          type="button"
          data-recheck

          onClick={() => void save()}
          disabled={update.isPending}
          aria-busy={update.isPending}
          className="flex min-h-11 items-center justify-center gap-2 rounded-control bg-chestnut px-5 text-sm font-semibold text-ivory disabled:opacity-60"
        >
          {update.isPending && <Spinner className="size-4" />} {t("saveDetails")}
        </button>
      </div>
      {sameName.dialog}
    </div>
  );
}

// adding a party (partyId "new", starting on the list's type) or editing one; the admin only. Edit starts from the
// saved details once, when it opens, so a live refresh doesn't overwrite what's being typed. On saving, `onSaved`
// gets the party (its type may have changed, which moves it to another list).
export function PartySheet({
  partyId,
  type,
  startTypes,
  onClose,
  onSaved,
  active,
}: {
  // editing: whether they're active, as a switch at the top (it saves at once)
  active?: { on: boolean; onFlip: (on: boolean) => void };
  partyId: string | "new" | null;
  type: PartyType;
  // the types a new one starts with (Entities → Parties, from the type picked there)
  startTypes?: PickedRole[];
  onClose: () => void;
  onSaved?: (party: { id: string; type: PartyType }) => void;
}) {
  const t = useTranslations("accounts.party.form");
  const sameName = useSameNameConfirm();
  const editing = partyId !== null && partyId !== "new";
  const read = useParty(editing ? partyId : "", editing);
  const { create, update, refreshAccounts } = usePartyActions();

  const [draft, setDraft] = useState<PartyDraft>(() => emptyDraft());
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // by the types ticked on the form: paid so far this year, only while TDS is on, for someone with no type (paid for
  // transport or labour) or an agent alone (brokerage), with the TDS taken too; a supplier only the amount; never a
  // customer or an employee. A transporter's declaration only for someone with no type
  const taxes = useSettings(!!partyId);
  const paidForWork = draft.types.length === 0 || draft.types.every((r) => r === "agent");
  const asksTds = paidForWork && !!taxes.settings?.taxAudit;
  const asksPaid = asksTds || (draft.types.includes("supplier") && !!taxes.settings?.tds194q);
  const ok = draftOk(draft) && !(asksTds && tdsOver(draft));
  // sent only when asked, so it stays as saved otherwise; a TDS that isn't asked stays within the amount
  const paidBefore = () => {
    const paid = Number(draft.paidBefore);
    return asksPaid
      ? {
          paidBefore: {
            balance: paid,
            tds: asksTds ? Number(draft.tdsBefore) : Math.min(Number(draft.tdsBefore), paid),
          },
        }
      : {};
  };

  const loaded = !editing || !!read.party;
  useEffect(() => {
    if (!partyId || !loaded) return;
    // a new one starts with the types of the list it's added from
    setDraft(
      editing
        ? draftFrom(read.party!)
        : {
            ...emptyDraft(),
            types:
              startTypes ??
              (type === "none" ? [] : [type]),
          },
    );
    setTried(false);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when it opens or first loads
  }, [partyId, loaded]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    setError(null);
    if (!ok) return;
    // the same name in the same town: asked first
    const sure = await sameName.confirm(draft, editing ? partyId : null);
    if (!sure) return;
    setDraft(sure);
    try {
      const details = { ...draftInput(sure), ...paidBefore() };
      const saved = editing
        ? await update.mutateAsync({ id: partyId, ...details })
        : await create.mutateAsync(details);
      toast.success(t(editing ? "toast.saved" : "toast.added", { name: partyLabel(saved) }));
      refreshAccounts();
      onSaved?.({ id: saved.id, type: kindOf(saved.types, saved.inCreditors) });
      onClose();
    } catch (err) {
      setError(t(`errors.${errorKey(err)}`));
    }
  }

  return (
    <>
      <Sheet
        open={!!partyId}
        title={t(editing ? "editTitle" : `addTitle.${type}`)}
        closeLabel={t("close")}
        onClose={onClose}
      >
        {!loaded ? (
          <p className="flex justify-center py-16 text-chestnut/70">
            <Spinner />
          </p>
        ) : (
          <form onSubmit={save} noValidate className="flex min-h-0 flex-1 flex-col">
            <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 py-5">
              {editing && active && <ActiveRow on={active.on} onFlip={active.onFlip} />}
              <PartyFields
                asksTypes
                draft={draft}
                onAddressesOpen={() => setTried(false)}
                onChange={(patch) => {
                  setError(null);
                  setDraft((d) => ({ ...d, ...patch }));
                }}
                tried={tried}
                partyId={editing ? partyId : null}
                transporter={draft.types.length === 0}
                asksPaid={asksPaid}
                asksTds={asksTds}
                rows
                photo
              />
            </div>
            <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
              {tried && !ok && <FieldMessage className="mt-0">{t("errors.fill")}</FieldMessage>}
              {error && <FieldMessage className="mt-0">{error}</FieldMessage>}
              <SubmitButton busy={create.isPending || update.isPending}>
                {t(editing ? "saveDetails" : "save")}
              </SubmitButton>
            </footer>
          </form>
        )}
      </Sheet>
      {/* above the sheet: the same name in the same town, asked before saving */}
      {sameName.dialog}
    </>
  );
}
