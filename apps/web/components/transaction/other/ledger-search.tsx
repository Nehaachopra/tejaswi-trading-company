"use client";

import { MapPin, Plus, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { ClearButton } from "~/components/ui/clear-button";
import { MicButton } from "~/components/ui/mic-button";
import { RequiredMark } from "~/components/ui/required-mark";
import { fieldClass, SubmitButton } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { Sheet } from "~/components/ui/sheet";
import {
  ADD_ON_IVORY,
  PICK_LIST,
  PICK_NEW,
  PICK_ROW,
  PICK_SEARCH,
  PICK_TWO_COLUMNS,
} from "~/components/ui/page-styles";
import { rupees, sentenceCase, titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";
import { useParty } from "~/providers/accounts";
import { useLenders } from "~/providers/entities";

import { SignedAmount } from "../../account/signed-amount";
import { PartyFace } from "../pickers/party-finder";
import { Field, FieldRows, SECTION_TITLE } from "../../account/party/party-fields";

import { pickRow } from "../shared/form-basics";
import { isBankName, ledgerName } from "../shared/ledger-name";
import { NameAndType } from "../shared/name-and-type";
import { PickedCard } from "../shared/picked-card";
import { PlacePicker } from "../shared/place-picker";
import { useChangeConfirm } from "../shared/change-confirm";
import { RenameLedgerPopup } from "../shared/ledger-name-popup";
import { type LenderDraft, LenderDetailForm } from "./lender-detail-form";
import { PartyDetailForm, type PartyPopupDraft } from "./party-detail-form";
import { NewLoanPart, SettleLoanPart } from "./lender-loan";
import { type PendingEdit, type PendingEntity, type SameAsOther, samePending, sameNewLender } from "./pending-entity";
import { RupeeBox } from "./rupee-box";
import { type NewLedger, type PickedAs, type SideChoice, useOtherEntry } from "./state";

// the six heads a new ledger can sit under (one under Profit or Loss counts in the worked-out result)
const HEADS = ["asset", "liability", "income", "expense", "profit", "loss"] as const;
type Head = (typeof HEADS)[number];
// the heads an entity's ledger sits under: only there does + New ledger ask whether it's one
const ENTITY_HEADS: Head[] = ["asset", "liability"];

// the entities a new one can be: a party or a transporter (added in Others' own party detail form), a lender (a bank
// or NBFC in its own form, an individual in the party form), or a borrower (any party or employee we lend to, a new one
// in the party form). Never a landlord (they're kept in Entities → Landlords)
const ENTITIES = ["party", "transporter", "lender", "borrower"] as const;
type Entity = (typeof ENTITIES)[number];
// a lender: a bank or NBFC (each in the lenders table), or an individual (any party, as a receipt's loan allows)
const LENDER_TYPES = ["bank", "nbfc", "individual"] as const;
type LenderType = (typeof LENDER_TYPES)[number];

// which entity a ledger belongs to, by the sub-group it sits in (none: one of our own heads; a landlord's is never listed)
const entityOf = (l: { masterKey: string | null; referenceId: string | null; bankLender: boolean }): Entity | "landlord" | null =>
  l.referenceId === null
    ? null
    : l.bankLender
      ? "lender"
      : l.masterKey === "rentPayable"
        ? "landlord"
        : "party";

// one side of the entry: first its Type (the six heads as buttons beside the label), then under Account that head's
// ledgers searched right in the card as a payment's Paid to is: the search box, the matches under it (two columns on a wide
// screen; a search also names matches under other heads) with + New ledger as the last row. Picked: it shows alone
// with Edit (an entity's details, or the name of a ledger the admin named) and Change. + New ledger leaves the list:
// "New debit account" (or credit) with Change under Account, as a payment's new supplier, then its name (never
// one a ledger has). Under Asset or Liability it asks first whether it's an entity: one is added in its own form and
// then picked
export function JournalLedgerSearch({
  side,
  value,
  onPick,
  individual,
  onIndividual,
  borrower,
  onBorrower,
  made,
  onMade,
  madeEntity,
  onMadeEntity,
  entityEdit,
  onEntityEdit,
  choice,
  onChoice,
  except = null,
  fixed = false,
}: {
  side: "debit" | "credit";
  value: string | null;
  // (`as`: a party picked as an individual lender, or as a borrower)
  onPick: (id: string | null, as?: PickedAs) => void;
  // the party picked or added is an individual lender: its loans as a lender's
  individual: boolean;
  onIndividual: (on: boolean) => void;
  // the party picked or added is a borrower: debited, a loan we give; credited, one of their loans paid back
  borrower: boolean;
  onBorrower: (on: boolean) => void;
  made: NewLedger | null;
  onMade: (made: NewLedger | null) => void;
  // a party, transporter or lender added in its popup: made only when the entry is saved
  madeEntity: PendingEntity | null;
  onMadeEntity: (made: PendingEntity | null) => void;
  // the picked entity's details changed in its popup: saved only with the entry
  entityEdit: PendingEdit | null;
  onEntityEdit: (edited: PendingEdit | null) => void;
  // the choices above the list as last picked (none yet: worked out from what's picked or made)
  choice: SideChoice | null;
  onChoice: (choice: SideChoice) => void;
  except?: string | null;
  // the choices above the list can't change (the credit of a bad debt: always a party), read as plain text
  fixed?: boolean;
}) {
  const {
    t,
    nameOf,
    ledgers,
    tried,
    refreshLedgers,
    nameTaken,
    nameUsed,
    day,
    creditLoan,
    setCreditLoan,
    debitSettle,
    setDebitSettle,
    debitGiven,
    setDebitGiven,
    creditSettle,
    setCreditSettle,
    markStarted,
    edited: saved,
    rename,
    setRename,
    newDebit,
    newDebitEntity,
    debitLender,
    debitLoanAccount,
  } = useOtherEntry();
  // the credit: never the debit's new ledger or new entity (the debit takes anything; the credit's Next checks again)
  const otherNew = side === "credit" ? newDebit : null;
  const otherNewEntity = side === "credit" ? newDebitEntity : null;
  const tc = useTranslations("common");
  const th = useTranslations("accounts.overview.heads");
  const tp = useTranslations("transactions.other.partyForm");
  const tl = useTranslations("transactions.loan");
  const [search, setSearch] = useState("");
  // the head picked first: kept from what's picked or made when the card opens again
  const [head, setHead] = useState<Head | null>(
    () =>
      choice?.head ??
      made?.head ??
      (madeEntity
        ? individual || madeEntity.entity === "lender"
          ? "liability"
          : borrower
            ? "asset"
            : null
        : null) ??
      ledgers?.find((l) => l.id === value)?.head ??
      null,
  );
  // a type picked for the debit side: the entry has started (leaving now asks first)
  useEffect(() => {
    if (side === "debit" && head) markStarted();
  }, [side, head, markStarted]);
  // + New ledger tapped: out of the list until its name is saved, an entity is added, or Change
  const [adding, setAdding] = useState(false);
  // under Asset or Liability, asked before the list: whether it's an entity, and which (the list shows only those)
  const [kind, setKind] = useState<"entity" | "none" | null>(() => {
    if (choice) return choice.kind;
    const l = ledgers?.find((x) => x.id === value);
    return made ? "none" : madeEntity ? "entity" : l ? (entityOf(l) ? "entity" : "none") : null;
  });
  const [entity, setEntity] = useState<Entity | null>(() => {
    if (choice) return choice.entity;
    const l = ledgers?.find((x) => x.id === value);
    // (an individual lender is a party, picked as a lender; a borrower a party picked as one)
    if (individual) return "lender";
    if (borrower) return "borrower";
    const of = l ? entityOf(l) : null;
    return madeEntity ? madeEntity.entity : of === "landlord" ? null : of;
  });
  // a lender's type, asked once Entity type is Lender: the list shows only those, + New lender opens that one's popup
  const { lenders } = useLenders(true);
  const [lenderType, setLenderType] = useState<LenderType | null>(() => {
    if (choice) return choice.lenderType;
    if (individual) return "individual";
    if (madeEntity?.entity === "lender") return (madeEntity.draft as LenderDraft).type;
    const l = ledgers?.find((x) => x.id === value);
    return (l && entityOf(l) === "lender" && lenders?.find((x) => x.id === l.referenceId)?.type) || null;
  });
  // the choices kept in the form, for when this side opens again
  useEffect(() => {
    onChoice({ head, kind, entity, lenderType });
  }, [head, kind, entity, lenderType, onChoice]);
  // the name as typed, saved by Save (checked against every ledger, cash and banks too)
  const [typed, setTyped] = useState("");
  // its Balance on 1 April (Asset or Liability only), as typed
  const [balance, setBalance] = useState("");
  const [nameError, setNameError] = useState<"empty" | "taken" | "sameBoth" | "bank" | null>(null);
  const [checking, setChecking] = useState(false);
  // a new one saved, opened again by Edit: given back on Cancel
  const [before, setBefore] = useState<NewLedger | null>(null);
  // an entity's form open: a new one, the one added and not saved yet ("pending"), or the picked one's details (its
  // details only: a lender's loan has its own popup under it)
  const [entityForm, setEntityForm] = useState<{ entity: Entity; id: string | "new" | "pending" } | null>(null);
  const [editingName, setEditingName] = useState(false);
  // this side tried to be the other side's own (Use them on it, or a new one just like its new one): said under the list
  const [sameAsOther, setSameAsOther] = useState(false);
  // a ledger from a popup's Use them: never the other side's (an individual lender's may be, for two of their loans)
  const asIndividual = entity === "lender" && lenderType === "individual";
  // (a borrower's may be too: a loan given debited, another of theirs paid back credited)
  const asBorrower = entity === "borrower";
  const pickAs: PickedAs = asIndividual ? "individual" : asBorrower ? "borrower" : null;
  const pickLedger = (id: string) => {
    if (id === except && !asIndividual && !asBorrower) return setSameAsOther(true);
    setSameAsOther(false);
    onPick(id, pickAs);
  };
  // the credit's popups: never the debit's new one, nor Use them on the debit's ledger (refused in the popup, which
  // stays open with its fields started again)
  const sameInPopup: SameAsOther | undefined =
    side === "credit"
      ? { entity: (p) => samePending(p, otherNewEntity) && !sameNewLender(p, otherNewEntity), ledger: (id) => id === except && !asIndividual && !asBorrower }
      : undefined;

  const picked = ledgers?.find((l) => l.id === value);
  // a new one being added: out of the list, on its own; one saved shows as a pick does
  const isNew = !picked && !made && !madeEntity && adding;
  // (the list stays under the New ledger popup)
  const listing = !picked && !made && !madeEntity;
  const entityHead = !!head && ENTITY_HEADS.includes(head);
  // a lender picked or added (a bank's, an NBFC's or an individual's): its loan part shows under it
  const lenderSide =
    (!!picked && entityOf(picked) === "lender") ||
    madeEntity?.entity === "lender" ||
    (individual && (!!picked || madeEntity?.entity === "party"));
  // a borrower picked or added: debited, the loan we give; credited, the loan paid back
  const borrowerSide = borrower && (!!picked || madeEntity?.entity === "party");

  // the matches: any but the other side's (a lender's may be on both, for two of its loans) and never a landlord's, by
  // name; the head's own, and (once something's typed) those under others
  const q = search.trim().toLowerCase();
  const matching = (ledgers ?? [])
    .filter((l) => entityOf(l) !== "landlord")
    .filter((l) => (l.id !== except || entityOf(l) === "lender" || asIndividual || asBorrower) && (q === "" || nameOf(l).toLowerCase().includes(q)))
    .sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  // (a party's list is a transporter's too: both are parties)
  // (a lender's by its type: a bank's or NBFC's from the lenders, an individual any party under any head; a borrower
  // any party or employee, under any head)
  const fitsKind = (l: (typeof matching)[number]) =>
    !entityHead ||
    (kind === "entity"
      ? entity === "transporter" || entity === "party"
        ? entityOf(l) === "party" && l.transporter === (entity === "transporter")
        : entity === "lender"
          ? lenderType === "individual"
            ? entityOf(l) === "party"
            : entityOf(l) === "lender" && lenders?.find((x) => x.id === l.referenceId)?.type === lenderType
          : entity === "borrower"
            ? entityOf(l) === "party"
            : entityOf(l) === entity
      : entityOf(l) === null);
  // (an entity's list: all of that entity whatever Type its ledger sits under, e.g. bank loans are Liability, a
  // transporter with no other role Asset)
  const anyHead = asIndividual || asBorrower || (entityHead && kind === "entity");
  // (a bad debt's credit: only parties whose ledger shows they owe us, from open dues or (a debtor under Asset) a
  // balance from 1 April; never an advance we paid, a supplier's or an employee's)
  const owesUs = (l: (typeof matching)[number]) =>
    l.balance.today.side === "debit" && l.balance.today.amount > 0 && (l.owedDues.length > 0 || l.head === "asset");
  const shown = matching.filter((l) => (l.head === head || anyHead) && fitsKind(l) && (!fixed || owesUs(l)));
  // the list once there's enough to list: the head, and under Asset or Liability the account type (and entity type,
  // and a lender's type)
  const canList =
    !!head &&
    (!entityHead ||
      kind === "none" ||
      (kind === "entity" && entity !== null && (entity !== "lender" || lenderType !== null)));
  const elsewhere = q === "" || anyHead ? [] : matching.filter((l) => l.head !== head);

  // + New ledger: the name box starts with what was searched
  const startNew = () => {
    setAdding(true);
    setTyped(ledgerName(search.trim()));
    setBalance("");
    setNameError(null);
  };

  // starts the choice again: the search back, nothing picked or made
  const change = () => {
    setBefore(null);
    setSameAsOther(false);
    setEditingName(false);
    setSearch("");
    setAdding(false);
    setTyped("");
    setNameError(null);
    onMade(null);
    onMadeEntity(null);
    onEntityEdit(null);
    onPick(null);
  };

  // Edit on a new one saved: its name in the box again, Not an entity kept
  const editNew = () => {
    if (!made) return;
    setBefore(made);
    setTyped(made.name);
    setBalance(made.openingBalance === null ? "" : String(made.openingBalance));
    setKind("none");
    setNameError(null);
    setAdding(true);
    onMade(null);
  };
  // Cancel: an edited one as it was, otherwise back to the list
  const cancelNew = () => {
    if (!before) return change();
    onMade(before);
    setBefore(null);
    setAdding(false);
  };

  // the Type picked: the list starts again under it; a new one being added moves under it
  // another Type: the choices made under the one before (Account type, Entity type) start again
  const pickHead = (h: Head) => {
    if (h === head) return;
    setHead(h);
    setKind(null);
    setEntity(null);
    setLenderType(null);
  };

  // Save: a name typed that no ledger has (cash and banks too, asked of the server), then it shows as picked
  async function saveName() {
    const name = typed.trim();
    if (name === "" || !head) return setNameError("empty");
    // (never a bank's name: a bank is a bank account or a lender)
    if (isBankName(name)) return setNameError("bank");
    if (nameTaken(name)) return setNameError("taken");
    // never the new ledger the other side already has
    if (otherNew && otherNew.name.trim().toLowerCase() === name.toLowerCase())
      return setNameError("sameBoth");
    setChecking(true);
    try {
      if (await nameUsed(name)) return setNameError("taken");
    } catch {
      // no answer: the entry's own save checks again
    } finally {
      setChecking(false);
    }
    onPick(null);
    onMade({
      name,
      head,
      openingBalance:
        (head === "asset" || head === "liability") && Number(balance) > 0 ? Number(balance) : null,
    });
    setBefore(null);
    setAdding(false);
  }

  // a picked entity's details saved in its form: the list asked again (its name may have changed)
  async function entitySaved() {
    await refreshLedgers();
  }

  // a new entity from its popup: kept as typed, shown as picked, made only with the entry
  // (the credit's popup refuses the debit's own itself: see `sameInPopup`)
  const madeIt = (p: PendingEntity) => {
    setSameAsOther(false);
    onPick(null);
    onMade(null);
    onMadeEntity(p);
    // (a party added under Lender type Individual: an individual lender; under Borrower: a borrower)
    onIndividual(p.entity === "party" && asIndividual);
    onBorrower(p.entity === "party" && asBorrower);
    setAdding(false);
    setEntityForm(null);
  };
  // the popup's form as typed, for Edit on the one not saved yet
  const pendingOf = <T,>(e: Entity) =>
    entityForm?.id === "pending" && madeEntity?.entity === e ? (madeEntity.draft as T) : undefined;
  // a picked one's changes as typed before, for Edit again (none: its saved details)
  const editedOf = <T,>() => (entityEdit ? (entityEdit.draft as T) : undefined);
  // a picked lender's Bank or NBFC
  const lenderTypeOf = (l: { masterKey: string | null; referenceId: string | null; bankLender: boolean }) =>
    entityOf(l) === "lender" ? lenders?.find((x) => x.id === l.referenceId)?.type : undefined;
  // a bank's or NBFC's ledger: its lender (name and branch apart)
  const lenderOfLedger = (l: { masterKey: string | null; referenceId: string | null; bankLender: boolean }) =>
    entityOf(l) === "lender" ? lenders?.find((x) => x.id === l.referenceId) : undefined;
  // a picked one's changes from its popup: kept in the form, the popup closed. An edited entry asks first (its old name
  // and new); Go back keeps the popup open
  const { ask, dialog: askDialog } = useChangeConfirm();
  const edited = async (e: PendingEdit) => {
    if (saved && picked && !(await ask({ label: t(side), old: entityEdit?.name ?? nameOf(picked), now: e.name }))) return false;
    onEntityEdit(e);
    setEntityForm(null);
    return true;
  };

  return (
    <div className="flex flex-col gap-3">
      {askDialog}
      {/* its Type (the six heads) on a line of its own, then under Asset or Liability Account type with (an entity's)
          Entity type beside it: all accordions, under each other on a phone; the list under them shows only those */}
      {(listing || isNew) && (
        <div className="grid grid-cols-1 items-start gap-x-6 gap-y-3 sm:grid-cols-2">
          <div className={cn(pickRow, "sm:col-start-1")}>
            <span>
              {t("head")}
              <RequiredMark />
            </span>
            {fixed && head ? (
              <span className="flex min-h-11 items-center font-semibold">{th(head)}</span>
            ) : (
              <PlacePicker
                label={t("head")}
                places={HEADS.map((h) => ({ id: h, name: th(h), disabled: false }))}
                value={head}
                onPick={pickHead}
                invalid={tried && !head}
              />
            )}
          </div>
          {listing && entityHead && (
            <div className={cn(pickRow, "sm:col-start-1")}>
              <span>
                {t("accountType")}
                <RequiredMark />
              </span>
              {fixed && kind ? (
                <span className="flex min-h-11 items-center font-semibold">{t(kind === "entity" ? "entityYes" : "entityNo")}</span>
              ) : (
              <PlacePicker
                label={t("accountType")}
                places={(["entity", "none"] as const).map((k) => ({
                  id: k,
                  name: t(k === "entity" ? "entityYes" : "entityNo"),
                  disabled: false,
                }))}
                value={kind}
                onPick={(k) => {
                  // another Account type: Entity type (and Lender type) start again
                  if (k !== kind) {
                    setEntity(null);
                    setLenderType(null);
                  }
                  setKind(k);
                }}
                invalid={tried && kind === null}
              />
              )}
            </div>
          )}
          {listing && entityHead && kind === "entity" && (
            <div className={pickRow}>
              <span>
                {t("whichEntity")}
                <RequiredMark />
              </span>
              {fixed && entity ? (
                <span className="flex min-h-11 items-center font-semibold">{t(`entities.${entity}`)}</span>
              ) : (
                <PlacePicker
                  label={t("whichEntity")}
                  places={ENTITIES.map((e) => ({ id: e, name: t(`entities.${e}`), disabled: false }))}
                  value={entity}
                  onPick={(e) => {
                    // another Entity type: Lender type starts again
                    if (e !== entity) setLenderType(null);
                    setEntity(e);
                  }}
                  invalid={tried && entity === null}
                />
              )}
            </div>
          )}
          {/* a lender: Bank, NBFC or Individual, beside Entity type */}
          {listing && entityHead && kind === "entity" && entity === "lender" && (
            <div className={pickRow}>
              <span>
                {t("lenderType")}
                <RequiredMark />
              </span>
              <PlacePicker
                label={t("lenderType")}
                places={LENDER_TYPES.map((k) => ({ id: k, name: tl(`lenders.${k}`), disabled: false }))}
                value={lenderType}
                onPick={setLenderType}
                invalid={tried && lenderType === null}
              />
            </div>
          )}
        </div>
      )}

      {/* Account: the search and list under it, or the new one, or the one picked */}
      {((canList && listing) || isNew || made || madeEntity || picked) && (
        <h3 className={cn(SECTION_TITLE, "pt-2")}>{t("accountHeading")}</h3>
      )}

      {/* the search, only while choosing, once the head is picked */}
      {listing && canList && (
        <label className={cn(PICK_SEARCH, fieldClass(tried))}>
          <Search className="size-4 shrink-0" aria-hidden />
          <input
            type="search"
            value={search}
            maxLength={60}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("searchLedger")}
            aria-invalid={tried || undefined}
            className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-chestnut/60"
          />
          {search && (
            <ClearButton onClear={() => setSearch("")} label={tc("clearSearch")} surface="ivory" />
          )}
          <MicButton onText={setSearch} />
        </label>
      )}

      {/* the head's matches, each its name and its balance on the right; then a search's matches under other heads,
          each with its head under it; + New ledger last */}
      {listing && canList && (
        <div className={cn(PICK_LIST, PICK_TWO_COLUMNS)}>
          {/* a party as a payment's list shows them (names, types, phone and town; due or advance); any
              other ledger its name and balance */}
          {shown.map((l) =>
            l.party ? (
              <button key={l.id} type="button" onClick={() => onPick(l.id, pickAs)} className={PICK_ROW}>
                <PartyFace
                  name={l.party.name}
                  shortName={l.party.shortName}
                  types={l.party.types}
                  phone={l.party.phone}
                  city={l.party.city}
                  labels={l.transporter ? [t("entities.transporter")] : undefined}
                  // chips scrolling beside the name, what's due or in advance on the name's line
                  scrollChips
                  aside={<PartyOwesAside ledger={l} />}
                />
              </button>
            ) : (
              <button key={l.id} type="button" onClick={() => onPick(l.id)} className={PICK_ROW}>
                {/* a bank or NBFC: its name, its branch under it with a pin (as a party's town); any other ledger its name */}
                {lenderOfLedger(l) ? (
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate font-semibold">{titleCase(lenderOfLedger(l)!.name)}</span>
                    {lenderOfLedger(l)!.branch && (
                      <span className="flex items-center gap-1 text-xs">
                        <MapPin className="size-3.5" aria-hidden /> {titleCase(lenderOfLedger(l)!.branch!)}
                      </span>
                    )}
                  </span>
                ) : (
                  <span className="min-w-0 flex-1 truncate font-semibold">{nameOf(l)}</span>
                )}
                {l.balance.today.amount !== 0 && (
                  <SignedAmount
                    balance={l.balance.today}
                    head={l.head}
                    className="shrink-0 text-sm"
                  />
                )}
              </button>
            ),
          )}
          {shown.length === 0 && <p className="col-span-full px-1 py-2 text-sm">{t(q === "" ? "noneYet" : "noLedger")}</p>}
          {elsewhere.length > 0 && (
            <>
              <h3 className="col-span-full px-1 pb-1 pt-3 text-xs font-semibold uppercase tracking-[0.08em] opacity-60">
                {t("otherHeads")}
              </h3>
              {elsewhere.map((l) => (
                <button key={l.id} type="button" onClick={() => onPick(l.id)} className={PICK_ROW}>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-semibold">{nameOf(l)}</span>
                    <span className="text-xs opacity-70">{th(l.head)}</span>
                  </span>
                  {l.balance.today.amount !== 0 && (
                    <SignedAmount
                      balance={l.balance.today}
                      head={l.head}
                      className="shrink-0 text-sm"
                    />
                  )}
                </button>
              ))}
            </>
          )}

          {/* + Add new ledger, or (an entity picked under Asset or Liability) the entity's own, its form a popup (a bad
              debt's: a party from before the app, with what they owed on 1 April) */}
          <div className={PICK_NEW}>
            <button
              type="button"
              onClick={
                entityHead && kind === "entity" && entity
                  ? // (an individual lender or a borrower: a new party, in the party popup)
                    () => setEntityForm({ entity: asIndividual || asBorrower ? "party" : entity, id: "new" })
                  : startNew
              }
              className={ADD_ON_IVORY}
            >
              <Plus className="size-4" aria-hidden />{" "}
              {entityHead && kind === "entity" && entity
                ? t(`addEntity.${entity}`)
                : t("addLedger")}
            </button>
          </div>
        </div>
      )}

      {listing && sameAsOther && (
        <FieldMessage className="mt-0">{t("errors.sameBoth")}</FieldMessage>
      )}

      {/* + Add new ledger: a popup with its Ledger name and, under Asset or Liability, its Balance (on 1 April) */}
      {isNew && (
        <Sheet popup open title={t("newLedgerTitle")} closeLabel={t("cancel")} onClose={cancelNew}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void saveName();
            }}
            noValidate
            className="flex min-h-0 flex-1 flex-col"
          >
            <div className="@container flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-5">
              <FieldRows>
                <Field
                  label={t("ledgerName")}
                  required
                  error={
                    !!nameError &&
                    t(
                      nameError === "taken"
                        ? "errors.taken"
                        : nameError === "sameBoth"
                          ? "errors.sameBoth"
                          : nameError === "bank"
                            ? "errors.bank"
                            : "missing.name",
                    )
                  }
                >
                  <input
                    autoFocus
                    value={typed}
                    maxLength={150}
                    onChange={(e) => {
                      setNameError(null);
                      setTyped(ledgerName(e.target.value));
                    }}
                    aria-invalid={!!nameError || undefined}
                    className={cn(
                      "min-h-11 w-full min-w-0 px-3 text-base",
                      fieldClass(!!nameError),
                    )}
                  />
                </Field>
                {(head === "asset" || head === "liability") && (
                  <Field label={tp("balance")}>
                    <RupeeBox value={balance} onChange={setBalance} bad={false} />
                  </Field>
                )}
              </FieldRows>
            </div>
            <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
              <SubmitButton busy={checking}>{t("saveName")}</SubmitButton>
            </footer>
          </form>
        </Sheet>
      )}

      {/* a new one saved: its name with its type and "New" in chips beside it, then Edit and Change */}
      {made && (
        <PickedCard
          onEdit={editNew}
          onChange={change}
        >
          <NameAndType name={made.name} type={made.head ? [th(made.head)] : []} tag={t("newTag")} scrollChips />
        </PickedCard>
      )}

      {/* an entity added in its popup, not saved yet: its name (a lender's branch under it), "new" on the right, then
          Edit (the popup again, as typed) and Change; "New" in its chips */}
      {madeEntity && (
        <PickedCard
          onEdit={() => setEntityForm({ entity: madeEntity.entity, id: "pending" })}
          onChange={change}
        >
          {/* a party or transporter as a picked party shows: names, phone and town (its kind in the chip);
              a lender its name and branch */}
          {madeEntity.entity !== "lender" ? (
            <PartyFace
              {...faceOf(madeEntity)}
              head={head ? th(head) : undefined}
              types={[]}
              labels={[individual ? tl("lenders.individual") : borrower ? t("entities.borrower") : t(`entities.${madeEntity.entity}`)]}
              tag={t("newTag")}
              scrollChips
            />
          ) : (
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <NameAndType
                scrollChips
                name={madeEntity.name}
                type={[
                  madeEntity.input.kind === "lender"
                    ? tl(`lenders.${madeEntity.input.lender.type}`)
                    : t(`entities.${madeEntity.entity}`),
                  ...(head ? [th(head)] : []),
                ]}
                tag={t("newTag")}
              />
              {madeEntity.sub && (
                <span className="flex items-center gap-1 text-xs">
                  <MapPin className="size-3.5 shrink-0" aria-hidden />
                  <span className="min-w-0 truncate">{madeEntity.sub}</span>
                </span>
              )}
            </span>
          )}
        </PickedCard>
      )}
      {/* an existing one, alone: Edit for an entity's details or a ledger the admin named (built-in ones keep their
          names), and Change */}
      {picked && (
        <>
          <PickedCard
            onEdit={
              entityOf(picked) && entityOf(picked) !== "landlord"
                ? () => setEntityForm({ entity: entityOf(picked) as Entity, id: picked.referenceId! })
                : picked.custom
                  ? () => setEditingName(true)
                  : undefined
            }
            // (an edit: the ledger stays as saved, so no Change; Edit still renames it)
            onChange={saved ? undefined : change}
          >
            {/* its details changed here and not saved yet: a party as it now reads, "edited" under it; a lender its
                new name and branch */}
            {entityEdit && (entityEdit.entity === "party" || entityEdit.entity === "transporter") ? (
              <PickedAccount
                ledger={picked}
                name={entityEdit.name}
                master={th(picked.head)}
                kind={picked.transporter ? t("entities.transporter") : undefined}
                edited={faceOf(entityEdit)}
                aside={entityOf(picked) === "party" ? <PartyOwesAside ledger={picked} picked /> : undefined}
              />
            ) : entityEdit ? (
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <NameAndType
                  scrollChips
                  name={entityEdit.name}
                  type={[...(lenderTypeOf(picked) ? [tl(`lenders.${lenderTypeOf(picked)!}`)] : []), th(picked.head)]}
                />
                {entityEdit.sub && (
                  <span className="flex items-center gap-1 text-xs">
                    <MapPin className="size-3.5 shrink-0" aria-hidden />
                    <span className="min-w-0 truncate">{entityEdit.sub}</span>
                  </span>
                )}
                </span>
            ) : (
              <PickedAccount
                ledger={picked}
                // (an edit: its new name, until the edit is saved)
                name={rename[side] ? sentenceCase(rename[side]!) : nameOf(picked)}
                master={th(picked.head)}
                kind={picked.transporter ? t("entities.transporter") : undefined}
                // a party, as a payment's Paid to shows them: what's due or in advance, on its name's line
                aside={entityOf(picked) === "party" ? <PartyOwesAside ledger={picked} picked /> : undefined}
              />
            )}
          </PickedCard>
          {/* Edit on a bank or NBFC: its details right under it, as a receipt's loan has them (changes kept with the
              entry) */}
          {entityForm?.entity === "lender" && entityForm.id !== "new" && entityForm.id !== "pending" && (
            <LenderDetailForm
              inline
              same={sameInPopup}
              lenderId={entityForm.id}
              pending={editedOf<LenderDraft>()}
              onClose={() => setEntityForm(null)}
              onSaved={() => {
                setEntityForm(null);
                void entitySaved();
              }}
              onEditDraft={edited}
            />
          )}
          {/* Edit on a ledger the admin named: its name in a popup, as + New ledger has it */}
          {editingName && (
            <RenameLedgerPopup
              ledgerId={picked.id}
              name={rename[side] ? sentenceCase(rename[side]!) : nameOf(picked)}
              // (its own saved name is never taken)
              taken={(n) => n.toLowerCase() !== picked.name.toLowerCase() && nameTaken(n)}
              confirm={saved ? t(side) : undefined}
              // an edit: the new name kept in the form, saved with the edit (its own name back: no rename)
              onPending={
                saved
                  ? (n) => {
                      setRename((r) => ({ ...r, [side]: n.toLowerCase() === picked.name.toLowerCase() ? null : n }));
                      setEditingName(false);
                    }
                  : undefined
              }
              onSaved={() => {
                setEditingName(false);
                void refreshLedgers();
              }}
              onClose={() => setEditingName(false)}
            />
          )}
        </>
      )}

      {/* a lender picked (or added): credited, its new loan's account and terms; debited, the loan it settles (a new
          lender has none yet, only + New loan) */}
      {lenderSide && side === "credit" && (
          <NewLoanPart
            lenderId={picked && entityOf(picked) === "lender" ? picked.referenceId : null}
            draft={creditLoan}
            // (the debit's lender, picked or the same new one: never the account of the loan it settles)
            debitAccount={
              (picked && entityOf(picked) === "lender" && picked.referenceId === debitLender) ||
              sameNewLender(madeEntity, newDebitEntity)
                ? debitLoanAccount
                : ""
            }
            onChange={(patch) => setCreditLoan((d) => ({ ...d, ...patch }))}
            tried={tried}
            day={day}
          />
        )}
      {lenderSide && side === "debit" && (
          <SettleLoanPart
            lenderId={picked && entityOf(picked) === "lender" ? picked.referenceId : null}
            partyId={individual && picked ? picked.referenceId : null}
            draft={debitSettle}
            onChange={(patch) => setDebitSettle((d) => ({ ...d, ...patch }))}
            tried={tried}
            day={day}
          />
        )}

      {/* a borrower picked (or added): debited, the loan we give (interest only); credited, the loan paid back (one of
          theirs, or one from before the app) */}
      {borrowerSide && side === "debit" && (
        <NewLoanPart draft={debitGiven} onChange={(patch) => setDebitGiven((d) => ({ ...d, ...patch }))} tried={tried} day={day} />
      )}
      {borrowerSide && side === "credit" && (
        <SettleLoanPart
          given
          lenderId={null}
          partyId={picked ? picked.referenceId : null}
          draft={creditSettle}
          onChange={(patch) => setCreditSettle((d) => ({ ...d, ...patch }))}
          tried={tried}
          day={day}
        />
      )}

      {/* a new party or transporter (or the one added, opened again): Others' own party detail form, as a popup;
          Save party hands it back, made with the entry */}
      {(entityForm?.entity === "party" || entityForm?.entity === "transporter") &&
        (entityForm.id === "new" || entityForm.id === "pending") && (
          <PartyDetailForm
            same={sameInPopup}
            // (a bad debt's credit: what they owed us on 1 April asked)
            owes={fixed}
            transporter={entityForm.entity === "transporter"}
            pending={pendingOf<PartyPopupDraft>(entityForm.entity)}
            onClose={() => setEntityForm(null)}
            onSaved={() => undefined}
            onDraft={madeIt}
            onUse={(ledgerId) => {
              setAdding(false);
              onMadeEntity(null);
              void refreshLedgers().then(() => pickLedger(ledgerId));
            }}
          />
        )}

      {/* a picked party's details: the same popup, filled with them, saved at once */}
      {entityForm?.entity === "party" && entityForm.id !== "new" && entityForm.id !== "pending" && (
        <PartyDetailForm
          same={sameInPopup}
          partyId={entityForm.id}
          transporter={false}
          pending={editedOf<PartyPopupDraft>()}
          onClose={() => setEntityForm(null)}
          onSaved={() => void entitySaved()}
          onEditDraft={edited}
          onUse={(ledgerId) => void refreshLedgers().then(() => pickLedger(ledgerId))}
        />
      )}
      {/* a new bank or NBFC (or the one added, opened again): its own form, as a popup, made with the entry */}
      {entityForm?.entity === "lender" && (entityForm.id === "new" || entityForm.id === "pending") && (
        <LenderDetailForm
          same={sameInPopup}
          type={lenderType === "bank" || lenderType === "nbfc" ? lenderType : undefined}
          pending={entityForm.id === "pending" ? pendingOf<LenderDraft>("lender") : undefined}
          onClose={() => setEntityForm(null)}
          onSaved={() => {
            setEntityForm(null);
            void entitySaved();
          }}
          onDraft={madeIt}
        />
      )}
    </div>
  );
}

// a picked ledger as a payment's Paid to shows it, its master in the chip: a party with
// short name, full name, phone and town; a bank or NBFC with its name and branch; any other ledger its name alone
function PickedAccount({
  ledger,
  name,
  master,
  extra,
  edited,
  kind,
  newTag,
  aside,
}: {
  // a party's due or advance, on its name's line
  aside?: React.ReactNode;
  ledger: { masterKey: string | null; referenceId: string | null; bankLender: boolean };
  // a plain ledger the entry being edited made: "New" in a chip after its Type
  newTag?: string;
  // the chip's word in place of its types (a transporter)
  kind?: string;
  name: string;
  master: string;
  // a party's details as changed in its popup (not saved yet), shown in place of the saved ones
  edited?: Face;
  // a line under it
  extra?: React.ReactNode;
}) {
  const entity = entityOf(ledger);
  const isParty = entity === "party";
  const { party } = useParty(ledger.referenceId ?? "", isParty);
  const { lenders } = useLenders(true);
  const tl = useTranslations("transactions.loan");
  if (isParty && party) {
    // as a payment's Paid to shows them: their types in the chips, not the head
    const f = edited ?? {
      name: party.name,
      shortName: party.shortName,
      phone: party.phone,
      city: party.city,
    };
    const face = (
      <PartyFace
        head={master}
        name={f.name}
        shortName={f.shortName}
        types={party.types}
        phone={f.phone}
        city={f.city}
        labels={kind ? [kind] : undefined}
        scrollChips
        aside={aside}
      />
    );
    // a line under it
    return extra ? (
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        {face}
        {extra}
      </span>
    ) : (
      face
    );
  }
  const lender =
    entity === "lender" ? lenders?.find((l) => l.id === ledger.referenceId) : undefined;
  if (lender)
    return (
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        {/* its name, its chips beside it (scrolling sideways when too many) */}
        <span className="flex min-w-0 items-center gap-2">
        <span className="max-w-[60%] shrink-0 truncate font-heading text-base font-bold">{lender.name}</span>
        <span className="flex min-w-0 touch-pan-x items-center gap-1.5 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden flex-1">
          <span className="shrink-0 rounded-control border border-current/40 px-1.5 py-0.5 text-xs">
            {tl(`lenders.${lender.type}`)}
          </span>
          <span className="shrink-0 rounded-control border border-current/40 px-1.5 py-0.5 text-xs">
            {master}
          </span>
        </span>
        </span>
        {lender.branch && (
          <span className="flex items-center gap-1 text-xs">
            <MapPin className="size-3.5 shrink-0" aria-hidden />
            <span className="min-w-0 truncate">{lender.branch}</span>
          </span>
        )}
        {extra}
      </span>
    );
  // a line under it
  if (extra)
    return (
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <NameAndType name={name} type={master} tag={newTag} scrollChips />
        {extra}
      </span>
    );
  return <NameAndType name={name} type={master} tag={newTag} scrollChips />;
}

// a party's face: names, phone and town
type Face = { name: string; shortName: string | null; phone: string | null; city: string | null };

// a picked party's changes, as its card shows them: from its popup's form as typed
export function faceOf(e: Pick<PendingEdit, "draft">): Face {
  const d = e.draft as {
    name: string;
    shortName: string;
    phone: string;
    addresses?: { city: string }[];
  };
  const city = d.addresses?.[0]?.city ?? "";
  return {
    name: d.name.trim(),
    shortName: d.shortName.trim() || null,
    phone: d.phone || null,
    city: city || null,
  };
}

// what's due or in advance with a party, on the right of its picked card as a payment's Paid to has it:
// due when the balance sits on its head's own side (an asset's debit, a liability's credit), advance otherwise
// (picked: the amount level with the name, the word down on the phone and town line)
function PartyOwesAside({
  ledger,
  picked = false,
}: {
  ledger: { head: string; balance: { today: { amount: number; side: "debit" | "credit" } } };
  picked?: boolean;
}) {
  const t = useTranslations("transactions.picker");
  const b = ledger.balance.today;
  if (b.amount <= 0) return null;
  const due = b.side === (ledger.head === "asset" ? "debit" : "credit");
  return (
    <span
      className={cn(
        "flex shrink-0 flex-col items-end gap-0.5 text-right",
        picked && "justify-between self-stretch",
      )}
    >
      <span className="tabular text-sm font-semibold">{rupees(b.amount)}</span>
      <span className="text-xs opacity-70">{due ? t("due") : t("advance")}</span>
    </span>
  );
}
