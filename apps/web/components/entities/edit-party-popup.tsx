"use client";

import { ChevronLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { SubmitButton } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { Spinner } from "~/components/ui/icons/spinner";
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
  employmentProblems,
  PartyFields,
  type PartyDraft,
} from "../account/party/party-fields";
import { partyLabel } from "../account/party/party-kinds";
import { errorKey } from "../account/party/party-sheet";
import { useSameNameConfirm } from "../account/party/same-name";
import { addressFromPlace } from "./business-address";
import { EditPartyOther, tdsOverBalance } from "./edit-party-other";

// the popup's three steps, in order
const STEPS = ["personal", "address", "other"] as const;
type Step = (typeof STEPS)[number];

// what's still wrong on each step: personal details (phone, name, short name, email), the addresses, then other details
// (an employee's pay, TDS within the balance when it's asked, the PAN, the UPI ID)
function stepOk(d: PartyDraft, step: Step, asksTds: boolean, addressNeeded: boolean) {
  // (`addressNeeded`: an employee's or agent's address must be there, in full)
  const p = draftProblems(d, addressNeeded);
  if (step === "personal") return !p.party.phone && !p.party.name && !p.party.shortName && !p.party.email;
  if (step === "address") return p.addresses.every((a) => !a || Object.values(a).every((bad) => !bad));
  return (
    !p.party.pan &&
    !p.party.upi &&
    !(asksTds && tdsOverBalance(d)) &&
    Object.values(employmentProblems(d)).every((bad) => !bad)
  );
}

// the types this popup edits, each with its own title
export type EditKind = "customer" | "supplier" | "customer_supplier" | "employee" | "agent" | "borrower" | "lender" | "none";
const TITLE = {
  customer: "editCustomer",
  supplier: "editSupplier",
  customer_supplier: "editCustomerSupplier",
  employee: "editEmployee",
  agent: "editAgent",
  borrower: "editBorrower",
  lender: "editLender",
  none: "editOther",
} as const;
// a plus balance's side, as the Opening balances page signs it: a customer (and a customer | supplier: Debtor-creditors
// sit under Asset), a borrower and anyone else with no type (Parties, under Asset) owe us (debit); we owe a supplier, an employee, an agent or a
// lender (credit: their ledgers sit under Liability)
const USUAL = { customer: "debit", supplier: "credit", customer_supplier: "debit", employee: "credit", agent: "credit", borrower: "debit", lender: "credit", none: "debit" } as const;

// whom the edit popup is for, by a party's types: one type alone of these five, customer and supplier together, or no
// type (a borrower when we gave them a loan, else Others); anyone else edits in the sheet
export const editKindOf = (types: readonly string[], borrower = false): EditKind | null => {
  if (types.length === 0) return borrower ? "borrower" : "none";
  if (types.length === 2 && types.includes("customer") && types.includes("supplier")) return "customer_supplier";
  return types.length === 1 && ["customer", "supplier", "employee", "agent", "lender"].includes(types[0]!) ? (types[0] as EditKind) : null;
};

// the pen on a customer, supplier, employee or agent in Entities → Parties: a popup card in three steps, each label left
// and its box or dropdown right: personal details (phone, email, name, short name), Next; address details (a customer's
// or supplier's billing address and a shipping one, each with its GSTIN; an employee's or agent's address, as Add asks
// it), Next; other details (an employee's pay or an agent's commission, Balance, TDS deducted, PAN, UPI ID, and the Active
// switch), Save. The type stays as it is. The same name in the same town is asked about on the first Next; nothing is
// saved until Save
export function EditPartyPopup({
  partyId,
  kind,
  onClose,
}: {
  partyId: string | null;
  kind: EditKind;
  onClose: () => void;
}) {
  const t = useTranslations("accounts.party.form");
  const td = useTranslations("dues.oldDuePopup");
  const tc = useTranslations("transactions.chat");
  const tParties = useTranslations("parties");
  const open = partyId !== null;
  const read = useParty(partyId ?? "", open);
  const { update, setActive, refreshAccounts, refreshPayments } = usePartyActions();
  const sameName = useSameNameConfirm();
  const ownersCheck = useSameNameCheck();
  // TDS deducted: a customer's and a supplier's always; an agent's only while TDS is on (as Add agent asks it); never an
  // employee's
  const taxes = useSettings(open && kind === "agent");
  // an employee's or agent's address can't be left empty
  const addressNeeded = kind === "employee" || kind === "agent";
  const asksTds = kind === "customer" || kind === "supplier" || kind === "customer_supplier" || (kind === "agent" && !!taxes.settings?.taxAudit);
  const [draft, setDraft] = useState<PartyDraft | null>(null);
  const [active, setActiveOn] = useState(true);
  const [step, setStep] = useState<Step>("personal");
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // why the Active switch was refused on Save (something still owed, or pending orders), under the switch too
  const [activeError, setActiveError] = useState<string | null>(null);
  // the fresh check on Next found one the live check hadn't answered yet
  const [takenBy, setTakenBy] = useState(false);

  // each time it opens: back to the first step, the boxes filled once from the saved details (a live refresh never
  // overwrites what's typed)
  useEffect(() => {
    setDraft(null);
    setStep("personal");
    setTried(false);
    setError(null);
    setActiveError(null);
    setTakenBy(false);
  }, [partyId]);
  useEffect(() => {
    if (!open || draft || !read.party || read.party.id !== partyId) return;
    // Balance is the opening balance (this year's amount outside this website when there's none)
    const ob = read.party.openingBalance;
    const loaded = draftFrom(read.party);
    // one with no address saved gets an empty one to fill in (an employee's or agent's is needed)
    const from = loaded.addresses.length > 0 ? loaded : { ...loaded, addresses: [emptyAddress(true)] };
    setDraft(ob ? { ...from, paidBefore: `${ob.side === USUAL[kind] ? "" : "-"}${ob.amount}` } : from);
    setActiveOn(read.party.isActive);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only once it first loads
  }, [open, read.party, draft]);

  // an employee with no address saved: the empty one starts as the business address on Settings, while nothing's typed
  // in it
  const { place } = usePlaceOfBusiness(open && kind === "employee");
  const noAddressSaved = !!read.party && read.party.addresses.length === 0;
  useEffect(() => {
    if (!place || kind !== "employee" || !noAddressSaved) return;
    setDraft((d) => (d && d.addresses.length === 1 && blank(d.addresses[0]!) ? { ...d, addresses: [addressFromPlace(place, d.addresses[0]!)] } : d));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once the draft and the address are both in hand
  }, [place, noAddressSaved, draft === null]);

  // a phone another party has (once whole): the phone goes red with why, and Next won't move on
  const { phoneOwner } = usePartyOwners(draft && PHONE_PATTERN.test(draft.phone) ? draft.phone : "", "", partyId);
  const phoneTaken = !!phoneOwner || takenBy;

  const change = (patch: Partial<PartyDraft>) => {
    setError(null);
    if (patch.phone !== undefined) setTakenBy(false);
    setDraft((d) => (d ? { ...d, ...patch } : d));
  };
  const go = (to: Step) => {
    setTried(false);
    setError(null);
    setStep(to);
  };

  // Next on each step once it's right (the first asks about a taken phone or short name and the same name in the same
  // town); Save on the last: the details, then the Active switch if it was flipped
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!draft || !partyId) return;
    setError(null);
    if (!stepOk(draft, step, asksTds, addressNeeded) || (step === "personal" && phoneTaken)) return setTried(true);
    if (step === "personal") {
      try {
        const owners = await ownersCheck({ phone: draft.phone, shortName: draft.shortName.trim(), exceptId: partyId });
        if (owners.phoneOwner || owners.shortNameOwner) {
          if (owners.phoneOwner) setTakenBy(true);
          if (owners.shortNameOwner) change({ shortNameTaken: true });
          return setTried(true);
        }
      } catch (err) {
        return setError(t(`errors.${errorKey(err)}`));
      }
      const sure = await sameName.confirm(draft, partyId);
      if (!sure) return;
      setDraft(sure);
      return go("address");
    }
    if (step === "address") return go("other");
    try {
      const was = read.party?.openingBalance ?? null;
      // the signed Balance: its size, and its side by the sign
      const signed = Number(draft.paidBefore);
      const amount = Math.abs(signed);
      const side = signed < 0 ? (USUAL[kind] === "debit" ? "credit" : "debit") : USUAL[kind];
      const balanceChanged = amount > 0 ? !was || was.amount !== amount || was.side !== side : !!was;
      const saved = await update.mutateAsync({
        id: partyId,
        ...draftInput(draft),
        // Balance and the TDS deducted on it, when TDS is asked (no balance removes them), and the opening balance when it
        // changed (none takes it off): reversed and posted again under its OB number, with the change in its edit log
        ...(asksTds ? { paidBefore: { balance: amount, tds: Number(draft.tdsBefore) } } : {}),
        ...(balanceChanged ? { openingBalance: amount > 0 ? { amount, side } : null } : {}),
      });
      // made inactive only with nothing owed either way and no pending orders
      if (saved.isActive !== active) {
        try {
          await setActive.mutateAsync({ id: partyId, isActive: active });
        } catch (err) {
          const code = (err as { data?: { code?: string } })?.data?.code;
          refreshAccounts();
          const why = tParties(
            code === "PRECONDITION_FAILED" ? "errors.hasBalance" : code === "CONFLICT" ? "errors.hasOrders" : "errors.failed",
          );
          // the details are saved; only the switch was refused, so it goes back to how it was
          setActiveOn(saved.isActive);
          setActiveError(why);
          return setError(why);
        }
      }
      toast.success(t("toast.saved", { name: partyLabel(saved) }));
      refreshAccounts();
      refreshPayments();
      onClose();
    } catch (err) {
      setError(t(`errors.${errorKey(err)}`));
    }
  }
  const missing = tried && !!draft && !(stepOk(draft, step, asksTds, addressNeeded) && !(step === "personal" && phoneTaken));

  return (
    <>
      <Sheet popup open={open} title={t(TITLE[kind])} closeLabel={td("close")} onClose={onClose}>
        {!draft ? (
          <p className="flex justify-center py-16 text-chestnut/70">
            {read.loadFailed ? t("errors.network") : <Spinner />}
          </p>
        ) : (
          <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overflow-x-hidden px-5 py-5">
              {/* after the first step: back one step, as typed */}
              {step !== "personal" && (
                <button
                  type="button"
                  onClick={() => go(STEPS[STEPS.indexOf(step) - 1]!)}
                  className="flex min-h-12 w-full items-center gap-1.5 border-b border-chestnut/15 text-left text-sm font-semibold"
                >
                  <ChevronLeft className="size-5 shrink-0" aria-hidden />
                  {td("back")}
                </button>
              )}

              {/* personal details: phone and email, then name and short name */}
              {step === "personal" && (
                <PartyFields
                  part="personal"
                  draft={draft}
                  onChange={change}
                  tried={tried}
                  partyId={partyId}
                  rows
                  phoneFirst
                  asksPan={false}
                  asksRemarks={false}
                  phoneWrong={phoneTaken ? t("errors.phoneTaken") : null}
                  photo={false}
                />
              )}

              {/* address details: a customer's or supplier's billing address and a shipping one (each with its GSTIN); an
                  employee's or agent's one address, as Add asks it (an employee's without a GSTIN) */}
              {step === "address" && (
                <PartyFields
                  part="addresses"
                  asksRemarks={false}
                  draft={draft}
                  onChange={change}
                  tried={tried}
                  onAddressesOpen={() => setTried(false)}
                  partyId={partyId}
                  rows
                  photo={false}
                  oneAddress={addressNeeded || kind === "borrower" || kind === "lender" || kind === "none"}
                  // their address is needed, filled in full
                  strict={addressNeeded}
                  addressTitle={kind === "employee" || kind === "agent" || kind === "borrower" || kind === "lender" || kind === "none" ? t("address") : undefined}
                  asksGstin={kind !== "employee" && kind !== "borrower" && kind !== "lender"}
                />
              )}

              {/* other details: an employee's pay or an agent's commission, Balance, TDS deducted, PAN, UPI ID, then
                  whether they're active */}
              {step === "other" && (
                <EditPartyOther
                  kind={kind}
                  asksTds={asksTds}
                  draft={draft}
                  onChange={change}
                  tried={tried}
                  active={active}
                  onActive={(on) => {
                    setActiveError(null);
                    setError(null);
                    setActiveOn(on);
                  }}
                  activeError={activeError}
                />
              )}
            </div>

            {/* Next (Save on the last step), and what's missing or went wrong under it */}
            <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
              <SubmitButton busy={update.isPending || setActive.isPending}>
                {step === "other" ? t("saveDetails") : td("next")}
              </SubmitButton>
              {missing && <FieldMessage className="mt-0">{tc("oldLoanFill")}</FieldMessage>}
              {error && <FieldMessage className="mt-0">{error}</FieldMessage>}
            </footer>
          </form>
        )}
      </Sheet>
      {/* above the popup: the same name in the same town, asked before moving on */}
      {sameName.dialog && createPortal(sameName.dialog, document.body)}
    </>
  );
}
