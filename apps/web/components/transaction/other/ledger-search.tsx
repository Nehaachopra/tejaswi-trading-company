"use client";

import { MapPin, Plus, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { ClearButton } from "~/components/ui/clear-button";
import { MicButton } from "~/components/ui/mic-button";
import { RequiredMark } from "~/components/ui/required-mark";
import { fieldClass } from "~/components/ui/card-form";
import { ADD_ON_IVORY, PICK_LIST, PICK_NEW, PICK_ROW, PICK_SEARCH, PICK_TWO_COLUMNS } from "~/components/ui/page-styles";
import { cn } from "~/lib/utils";
import { useParty } from "~/providers/accounts";
import { useLenders } from "~/providers/entities";

import { SignedAmount } from "../../account/signed-amount";
import { HeadEdit } from "../pickers/ledger-picker";
import { PartyFace } from "../pickers/party-finder";
import { SECTION_TITLE } from "../../account/party/party-fields";
import { chip, fieldRow, pickRow } from "../shared/form-basics";
import { PickedCard } from "../shared/picked-card";
import { PlacePicker } from "../shared/place-picker";
import { LandlordDetailForm } from "./landlord-detail-form";
import { LenderDetailForm } from "./lender-detail-form";
import { PartyDetailForm } from "./party-detail-form";
import { NewLoanPart, SettleLoanPart } from "./lender-loan";
import { type NewLedger, useOtherEntry } from "./state";

// a row of buttons: its label as wide as a half row's (the same gap), the buttons filling the rest of the card
const BUTTONS_ROW = "sm:grid-cols-[calc(19%-1.035rem)_minmax(0,1fr)]";
// the buttons themselves at their own width, its words on one line
const FILL = "flex flex-wrap gap-2 [&>*]:whitespace-nowrap";

// the six heads a new ledger can sit under (one under Profit or Loss counts in the worked-out result)
const HEADS = ["asset", "liability", "income", "expense", "profit", "loss"] as const;
type Head = (typeof HEADS)[number];
// the heads an entity's ledger sits under: only there does + New ledger ask whether it's one
const ENTITY_HEADS: Head[] = ["asset", "liability"];

// the entities a new one can be: a party or a transporter (added in Others' own party detail form), a landlord, or a
// bank or NBFC we borrow from (each in its own Entities form)
const ENTITIES = ["party", "transporter", "landlord", "lender"] as const;
type Entity = (typeof ENTITIES)[number];

// a new ledger's name: letters, digits, spaces and & . - ( ) / only, up to 150 (ledgers.name)
const ledgerName = (raw: string) => raw.replace(/[^\p{L}\p{N} &.\-()/]/gu, "").replace(/\s{2,}/g, " ").slice(0, 150);

// which entity a ledger belongs to, by the sub-group it sits in (none: one of our own heads)
const entityOf = (l: { masterKey: string | null; referenceId: string | null }): Entity | null =>
  l.referenceId === null ? null : l.masterKey === "lenders" ? "lender" : l.masterKey === "rentPayable" ? "landlord" : "party";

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
  made,
  onMade,
  except = null,
}: {
  side: "debit" | "credit";
  value: string | null;
  onPick: (id: string | null) => void;
  made: NewLedger | null;
  onMade: (made: NewLedger | null) => void;
  except?: string | null;
}) {
  const { t, nameOf, ledgers, tried, refreshLedgers, nameTaken, nameUsed, day, creditLoan, setCreditLoan, debitSettle, setDebitSettle } = useOtherEntry();
  const tc = useTranslations("common");
  const th = useTranslations("accounts.overview.heads");
  const [search, setSearch] = useState("");
  // the head picked first: kept from what's picked or made when the card opens again
  const [head, setHead] = useState<Head | null>(() => made?.head ?? ledgers?.find((l) => l.id === value)?.head ?? null);
  // + New ledger tapped: out of the list until its name is saved, an entity is added, or Change
  const [adding, setAdding] = useState(false);
  // under Asset or Liability, asked before the list: whether it's an entity, and which (the list shows only those)
  const [kind, setKind] = useState<"entity" | "none" | null>(() => {
    const l = ledgers?.find((x) => x.id === value);
    return made ? "none" : l ? (entityOf(l) ? "entity" : "none") : null;
  });
  const [entity, setEntity] = useState<Entity | null>(() => {
    const l = ledgers?.find((x) => x.id === value);
    return l ? entityOf(l) : null;
  });
  // the name as typed, saved by Save (checked against every ledger, cash and banks too)
  const [typed, setTyped] = useState("");
  const [nameError, setNameError] = useState<"empty" | "taken" | null>(null);
  const [checking, setChecking] = useState(false);
  // a new one saved, opened again by Edit: given back on Cancel
  const [before, setBefore] = useState<NewLedger | null>(null);
  // an entity's form open: a new one, or the picked one's details
  const [entityForm, setEntityForm] = useState<{ entity: Entity; id: string | "new" } | null>(null);
  const [editingName, setEditingName] = useState(false);

  const picked = ledgers?.find((l) => l.id === value);
  // a new one being added: out of the list, on its own; one saved shows as a pick does
  const isNew = !picked && !made && adding;
  const listing = !picked && !made && !adding;
  const entityHead = !!head && ENTITY_HEADS.includes(head);

  // the matches: any but the other side's, by name; the head's own, and (once something's typed) those under others
  const q = search.trim().toLowerCase();
  const matching = (ledgers ?? [])
    .filter((l) => l.id !== except && (q === "" || nameOf(l).toLowerCase().includes(q)))
    .sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  // (a party's list is a transporter's too: both are parties)
  const fitsKind = (l: (typeof matching)[number]) =>
    !entityHead || (kind === "entity" ? entityOf(l) === (entity === "transporter" ? "party" : entity) : entityOf(l) === null);
  const shown = matching.filter((l) => l.head === head && fitsKind(l));
  // the list once there's enough to list: the head, and under Asset or Liability the account type (and entity type)
  const canList = !!head && (!entityHead || kind === "none" || (kind === "entity" && entity !== null));
  const elsewhere = q === "" ? [] : matching.filter((l) => l.head !== head);

  // + New ledger: the name box starts with what was searched
  const startNew = () => {
    setAdding(true);
    setTyped(ledgerName(search.trim()));
    setNameError(null);
  };

  // starts the choice again: the search back, nothing picked or made
  const change = () => {
    setBefore(null);
    setEditingName(false);
    setSearch("");
    setAdding(false);
    setTyped("");
    setNameError(null);
    onMade(null);
    onPick(null);
  };

  // Edit on a new one saved: its name in the box again, Not an entity kept
  const editNew = () => {
    if (!made) return;
    setBefore(made);
    setTyped(made.name);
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
  const pickHead = (h: Head) => setHead(h);

  // Save: a name typed that no ledger has (cash and banks too, asked of the server), then it shows as picked
  async function saveName() {
    const name = typed.trim();
    if (name === "" || !head) return setNameError("empty");
    if (nameTaken(name)) return setNameError("taken");
    setChecking(true);
    try {
      if (await nameUsed(name)) return setNameError("taken");
    } catch {
      // no answer: the entry's own save checks again
    } finally {
      setChecking(false);
    }
    onPick(null);
    onMade({ name, head });
    setBefore(null);
    setAdding(false);
  }

  // an entity saved in its form: the list asked again, and a new one's ledger picked (moving on)
  async function entitySaved(id: string) {
    const isNewEntity = entityForm?.id === "new";
    const fresh = await refreshLedgers();
    if (!isNewEntity) return;
    const ledger = fresh.find((l) => l.referenceId === id);
    setAdding(false);
    if (ledger) onPick(ledger.id);
  }

  return (
    <div className="flex flex-col gap-3">
      {/* its Type: the six heads as buttons, the label on the left; picking another starts the list again */}
      {(listing || isNew) && (
        <div className={cn(fieldRow, BUTTONS_ROW)}>
          <span>{t("head")}</span>
          <div role="radiogroup" aria-label={t("head")} className={FILL}>
            {HEADS.map((h) => (
              <button
                key={h}
                type="button"
                role="radio"
                aria-checked={head === h}
                aria-invalid={(tried && !head) || undefined}
                onClick={() => pickHead(h)}
                className={cn(chip(head === h), tried && !head && "border-danger")}
              >
                {th(h)}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* under Asset or Liability: Account type, and beside it (an entity's) Entity type, both accordions; the list
          under them shows only those */}
      {listing && entityHead && (
        <div className="grid grid-cols-1 items-start gap-x-6 gap-y-3 sm:grid-cols-2">
          <div className={pickRow}>
            <span>
              {t("accountType")}
              <RequiredMark />
            </span>
            <PlacePicker
              label={t("accountType")}
              places={(["entity", "none"] as const).map((k) => ({ id: k, name: t(k === "entity" ? "entityYes" : "entityNo"), disabled: false }))}
              value={kind}
              onPick={(k) => {
                setKind(k);
                if (k === "none") setEntity(null);
              }}
              invalid={tried && kind === null}
            />
          </div>
          {kind === "entity" && (
            <div className={pickRow}>
              <span>
                {t("whichEntity")}
                <RequiredMark />
              </span>
              <PlacePicker
                label={t("whichEntity")}
                places={ENTITIES.map((e) => ({ id: e, name: t(`entities.${e}`), disabled: false }))}
                value={entity}
                onPick={setEntity}
                invalid={tried && entity === null}
              />
            </div>
          )}
        </div>
      )}

      {/* Account: the search and list under it, or the new one, or the one picked */}
      {((canList && listing) || isNew || made || picked) && <h3 className={cn(SECTION_TITLE, "pt-2")}>{t("accountHeading")}</h3>}

      {/* a new one: "New debit account" (or credit), Change going back to the list */}
      {isNew && (
        <PickedCard oneLine onChange={change}>
          <span className="min-w-0 flex-1 truncate font-semibold">{t(side === "debit" ? "newDebit" : "newCredit")}</span>
        </PickedCard>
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
          {search && <ClearButton onClear={() => setSearch("")} label={tc("clearSearch")} surface="ivory" />}
          <MicButton onText={setSearch} />
        </label>
      )}

      {/* the head's matches, each its name and its balance on the right; then a search's matches under other heads,
          each with its head under it; + New ledger last */}
      {listing && canList && (
        <div className={cn(PICK_LIST, PICK_TWO_COLUMNS)}>
          {shown.map((l) => (
            <button key={l.id} type="button" onClick={() => onPick(l.id)} className={PICK_ROW}>
              <span className="min-w-0 flex-1 truncate font-semibold">{nameOf(l)}</span>
              {l.balance.today.amount !== 0 && <SignedAmount balance={l.balance.today} head={l.head} className="shrink-0 text-sm" />}
            </button>
          ))}
          {shown.length === 0 && <p className="col-span-full px-1 py-2 text-sm">{t("noLedger")}</p>}
          {elsewhere.length > 0 && (
            <>
              <h3 className="col-span-full px-1 pb-1 pt-3 text-xs font-semibold uppercase tracking-[0.08em] opacity-60">{t("otherHeads")}</h3>
              {elsewhere.map((l) => (
                <button key={l.id} type="button" onClick={() => onPick(l.id)} className={PICK_ROW}>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-semibold">{nameOf(l)}</span>
                    <span className="text-xs opacity-70">{th(l.head)}</span>
                  </span>
                  {l.balance.today.amount !== 0 && <SignedAmount balance={l.balance.today} head={l.head} className="shrink-0 text-sm" />}
                </button>
              ))}
            </>
          )}

          {/* + New ledger, or an entity's own (its form opens as a popup) */}
          <div className={PICK_NEW}>
            <button
              type="button"
              onClick={kind === "entity" && entity ? () => setEntityForm({ entity, id: "new" }) : startNew}
              className={ADD_ON_IVORY}
            >
              <Plus className="size-4" aria-hidden /> {kind === "entity" && entity ? t(`addEntity.${entity}`) : t("addLedger")}
            </button>
          </div>
        </div>
      )}

      {/* a new one (not an entity), as a payment's new supplier: its Ledger name, half a line on a wider screen; then
          Cancel and Save under it, on the right */}
      {isNew && (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-1 items-start gap-x-6 gap-y-3 sm:grid-cols-2">
            {/* its name (Account type and Entity type are asked above the list) */}
              <div className={fieldRow}>
                <label htmlFor={`${side}-ledger-name`}>
                  {t("ledgerName")}
                  <RequiredMark />
                </label>
                <span className="flex min-w-0 flex-col gap-1">
                  <input
                    id={`${side}-ledger-name`}
                    autoFocus
                    value={typed}
                    maxLength={150}
                    onChange={(e) => {
                      setNameError(null);
                      setTyped(ledgerName(e.target.value));
                    }}
                    onKeyDown={(e) => {
                      if (e.key !== "Enter") return;
                      e.preventDefault();
                      void saveName();
                    }}
                    aria-invalid={!!nameError || (tried && typed.trim() === "") || undefined}
                    className={cn("min-h-11 min-w-0 px-3 text-base", fieldClass(!!nameError || (tried && typed.trim() === "")))}
                  />
                  {nameError && <span className="text-sm text-danger">{t(nameError === "taken" ? "errors.taken" : "missing.name")}</span>}
                </span>
              </div>
          </div>

          {/* Cancel (back to the list) and Save, always under them on the right */}
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={cancelNew}
              className="min-h-11 w-full rounded-control border border-chestnut/50 px-5 text-sm font-semibold hover:border-chestnut sm:w-auto"
            >
              {t("cancel")}
            </button>
            <button
              type="button"
              onClick={() => void saveName()}
              aria-busy={checking}
              className="min-h-11 w-full rounded-control bg-chestnut px-5 text-sm font-semibold text-ivory sm:w-auto"
            >
              {t("saveName")}
            </button>
          </div>
        </div>
      )}

      {/* a new one saved: its name with its type beside, "new" on the right, then Edit and Change */}
      {made && (
        <PickedCard aside={<span className="shrink-0 text-xs opacity-80">{t("newTag")}</span>} onEdit={editNew} onChange={change}>
          <NameAndType name={made.name} type={made.head ? th(made.head) : ""} />
        </PickedCard>
      )}

      {/* an existing one, alone: Edit for an entity's details or a ledger the admin named (built-in ones keep their
          names), and Change */}
      {picked && (
        <>
          <PickedCard
            onEdit={
              entityOf(picked)
                ? () => setEntityForm({ entity: entityOf(picked)!, id: picked.referenceId! })
                : picked.custom
                  ? () => setEditingName((on) => !on)
                  : undefined
            }
            onChange={change}
          >
            <PickedAccount ledger={picked} name={nameOf(picked)} master={th(picked.head)} />
          </PickedCard>
          {editingName && (
            <HeadEdit
              ledgerId={picked.id}
              name={nameOf(picked)}
              onSaved={() => {
                setEditingName(false);
                void refreshLedgers();
              }}
              onCancel={() => setEditingName(false)}
            />
          )}
        </>
      )}

      {/* a lender picked: credited, its new loan's account and terms; debited, the loan it settles */}
      {picked && entityOf(picked) === "lender" && picked.referenceId && side === "credit" && (
        <NewLoanPart draft={creditLoan} onChange={(patch) => setCreditLoan((d) => ({ ...d, ...patch }))} tried={tried} day={day} />
      )}
      {picked && entityOf(picked) === "lender" && picked.referenceId && side === "debit" && (
        <SettleLoanPart
          lenderId={picked.referenceId}
          draft={debitSettle}
          onChange={(patch) => setDebitSettle((d) => ({ ...d, ...patch }))}
          tried={tried}
          day={day}
        />
      )}

      {/* a new party or transporter: Others' own party detail form, as a popup */}
      {(entityForm?.entity === "party" || entityForm?.entity === "transporter") && entityForm.id === "new" && (
        <PartyDetailForm
          transporter={entityForm.entity === "transporter"}
          onClose={() => setEntityForm(null)}
          onSaved={(id) => void entitySaved(id)}
          onUse={(ledgerId) => {
            setAdding(false);
            void refreshLedgers().then(() => onPick(ledgerId));
          }}
        />
      )}

      {/* a picked party's details: the same popup, filled with them */}
      {entityForm?.entity === "party" && entityForm.id !== "new" && (
        <PartyDetailForm
          partyId={entityForm.id}
          transporter={false}
          onClose={() => setEntityForm(null)}
          onSaved={(id) => void entitySaved(id)}
          onUse={(ledgerId) => void refreshLedgers().then(() => onPick(ledgerId))}
        />
      )}
      {/* a landlord or a bank or NBFC: its own form, as a popup too */}
      {entityForm?.entity === "landlord" && (
        <LandlordDetailForm
          landlordId={entityForm.id === "new" ? undefined : entityForm.id}
          onClose={() => setEntityForm(null)}
          onSaved={(id) => void entitySaved(id)}
          onUse={(ledgerId) => {
            setAdding(false);
            void refreshLedgers().then(() => onPick(ledgerId));
          }}
        />
      )}
      {entityForm?.entity === "lender" && (
        <LenderDetailForm
          lenderId={entityForm.id === "new" ? undefined : entityForm.id}
          onClose={() => setEntityForm(null)}
          onSaved={(id) => {
            setEntityForm(null);
            void entitySaved(id);
          }}
        />
      )}
    </div>
  );
}

// a picked ledger as a payment's Paid to shows a party: its name, bold, with its master in a small outlined chip beside
function NameAndType({ name, type }: { name: string; type: string }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="flex items-center gap-2">
        <span className="min-w-0 truncate font-heading text-base font-bold">{name}</span>
        {type && <span className="shrink-0 rounded-control border border-current/40 px-1.5 py-0.5 text-xs">{type}</span>}
      </span>
    </span>
  );
}

// a picked ledger as a payment's Paid to shows it, its master in the chip: a party or landlord (both parties) with
// short name, full name, phone and town; a bank or NBFC with its name and branch; any other ledger its name alone
function PickedAccount({
  ledger,
  name,
  master,
}: {
  ledger: { masterKey: string | null; referenceId: string | null };
  name: string;
  master: string;
}) {
  const entity = entityOf(ledger);
  const isParty = entity === "party" || entity === "landlord";
  const { party } = useParty(ledger.referenceId ?? "", isParty);
  const { lenders } = useLenders(true);
  if (isParty && party)
    return (
      <PartyFace name={party.name} shortName={party.shortName} types={party.types} phone={party.phone} city={party.city} labels={[master]} />
    );
  const lender = entity === "lender" ? lenders?.find((l) => l.id === ledger.referenceId) : undefined;
  if (lender)
    return (
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-center gap-2">
          <span className="min-w-0 truncate font-heading text-base font-bold">{lender.name}</span>
          <span className="shrink-0 rounded-control border border-current/40 px-1.5 py-0.5 text-xs">{master}</span>
        </span>
        {lender.branch && (
          <span className="flex items-center gap-1 text-xs">
            <MapPin className="size-3.5 shrink-0" aria-hidden />
            <span className="min-w-0 truncate">{lender.branch}</span>
          </span>
        )}
      </span>
    );
  return <NameAndType name={name} type={master} />;
}
