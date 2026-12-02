"use client";

import { Plus, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { ClearButton } from "~/components/ui/clear-button";
import { MicButton } from "~/components/ui/mic-button";
import { fieldClass } from "~/components/ui/card-form";
import { ADD_ON_IVORY, PICK_LIST, PICK_NEW, PICK_ROW, PICK_SEARCH, PICK_TWO_COLUMNS } from "~/components/ui/page-styles";
import { cn } from "~/lib/utils";
import { useLenders } from "~/providers/entities";

import { PartySheet } from "../../account/party/party-sheet";
import { SignedAmount } from "../../account/signed-amount";
import { LandlordSheet } from "../../entities/landlord-sheet";
import { LenderSheet } from "../../entities/lenders-manager";
import { HeadEdit } from "../pickers/ledger-picker";
import { chip, fieldRow } from "../shared/form-basics";
import { PickedCard } from "../shared/picked-card";
import { type NewLedger, useOtherEntry } from "./state";

// the six heads a new ledger can sit under (one under Profit or Loss counts in the worked-out result)
const HEADS = ["asset", "liability", "income", "expense", "profit", "loss"] as const;
type Head = (typeof HEADS)[number];
// the heads an entity's ledger sits under: only there does + New ledger ask whether it's one
const ENTITY_HEADS: Head[] = ["asset", "liability"];

// the entities a new one can be: a party (customer, supplier, employee, agent, a person lending), a landlord, or a bank
// or NBFC we borrow from, each added in its own Entities form
const ENTITIES = ["party", "landlord", "lender"] as const;
type Entity = (typeof ENTITIES)[number];

// a new ledger's name: letters, digits, spaces and & . - ( ) / only, up to 150 (ledgers.name)
const ledgerName = (raw: string) => raw.replace(/[^\p{L}\p{N} &.\-()/]/gu, "").replace(/\s{2,}/g, " ").slice(0, 150);

// which entity a ledger belongs to, by the sub-group it sits in (none: one of our own heads)
const entityOf = (l: { masterKey: string | null; referenceId: string | null }): Entity | null =>
  l.referenceId === null ? null : l.masterKey === "lenders" ? "lender" : l.masterKey === "rentPayable" ? "landlord" : "party";

// one side of the entry: first the head it sits under (six chips), then that head's ledgers searched right in the card
// as a payment's Paid to is: the search box, the matches under it (two columns on a wide screen; a search also names
// matches under other heads) with + New ledger as the last row. Picked: it shows alone with Edit (an entity's details,
// or the name of a ledger the admin named) and Change. + New ledger under Asset or Liability asks first whether it's an
// entity: one is added in its own form and then picked; any other is just its name (never one a ledger has), made
// under the head picked
export function JournalLedgerSearch({
  value,
  onPick,
  made,
  onMade,
  except = null,
}: {
  value: string | null;
  onPick: (id: string | null) => void;
  made: NewLedger | null;
  onMade: (made: NewLedger | null) => void;
  except?: string | null;
}) {
  const { t, nameOf, ledgers, tried, refreshLedgers } = useOtherEntry();
  const tp = useTranslations("transactions.picker");
  const tc = useTranslations("common");
  const th = useTranslations("accounts.overview.heads");
  const [search, setSearch] = useState("");
  // the head picked first: kept from what's picked or made when the card opens again
  const [head, setHead] = useState<Head | null>(() => made?.head ?? ledgers?.find((l) => l.id === value)?.head ?? null);
  // + New ledger: asking whether it's an entity, which one, or the name of one that isn't
  const [asking, setAsking] = useState<"entity" | "which" | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [addError, setAddError] = useState<"empty" | "used" | null>(null);
  // an entity's form open: a new one, or the picked one's details
  const [entityForm, setEntityForm] = useState<{ entity: Entity; id: string | "new" } | null>(null);
  const [editingName, setEditingName] = useState(false);

  const picked = ledgers?.find((l) => l.id === value);
  const listing = !picked && !made;

  // the matches: any but the other side's, by name; the head's own, and (once something's typed) those under others
  const q = search.trim().toLowerCase();
  const matching = (ledgers ?? [])
    .filter((l) => l.id !== except && (q === "" || nameOf(l).toLowerCase().includes(q)))
    .sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  const shown = matching.filter((l) => l.head === head);
  const elsewhere = q === "" ? [] : matching.filter((l) => l.head !== head);

  // + New ledger: under Asset or Liability, whether it's an entity first; otherwise its name at once
  const startNew = () => {
    setAddError(null);
    if (head && ENTITY_HEADS.includes(head)) setAsking("entity");
    else setAdding(ledgerName(search.trim()));
  };

  // starts the choice again: the search back, nothing picked or made
  const change = () => {
    setEditingName(false);
    setSearch("");
    setAsking(null);
    setAdding(null);
    onMade(null);
    onPick(null);
  };

  // the new ledger's name, used once typed and not a name a ledger already has (the server checks cash and banks too)
  const useNew = () => {
    if (adding === null || adding.trim() === "" || !head) return setAddError("empty");
    const name = adding.trim().toLowerCase();
    if ((ledgers ?? []).some((l) => l.name.toLowerCase() === name || nameOf(l).toLowerCase() === name)) return setAddError("used");
    onPick(null);
    onMade({ name: adding.trim(), head });
    setAdding(null);
    setAsking(null);
    setAddError(null);
  };

  // an entity saved in its form: the list asked again, and a new one's ledger picked (moving on)
  async function entitySaved(id: string) {
    const isNew = entityForm?.id === "new";
    const fresh = await refreshLedgers();
    if (!isNew) return;
    const ledger = fresh.find((l) => l.referenceId === id);
    setAsking(null);
    if (ledger) onPick(ledger.id);
  }

  return (
    <div className="flex flex-col gap-3">
      {/* the head first: picking another starts the list again */}
      {listing && (
        <div className={fieldRow}>
          <span>{t("head")}</span>
          <div role="radiogroup" aria-label={t("head")} className="flex flex-wrap gap-2">
            {HEADS.map((h) => (
              <button
                key={h}
                type="button"
                role="radio"
                aria-checked={head === h}
                aria-invalid={(tried && !head) || undefined}
                onClick={() => {
                  setHead(h);
                  setAsking(null);
                  setAdding(null);
                }}
                className={cn(chip(head === h), tried && !head && "border-danger")}
              >
                {th(h)}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* the search, only while choosing, once the head is picked */}
      {listing && head && (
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
      {listing && head && (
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

          <div className={PICK_NEW}>
            {asking === null && adding === null && (
              <button type="button" onClick={startNew} className={ADD_ON_IVORY}>
                <Plus className="size-4" aria-hidden /> {t("addLedger")}
              </button>
            )}

            {/* first: whether it's an entity */}
            {asking === "entity" && (
              <NewQuestion question={t("isEntity")} onCancel={() => setAsking(null)}>
                <button type="button" onClick={() => setAsking("which")} className={chip(false)}>
                  {t("entityYes")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAsking(null);
                    setAddError(null);
                    setAdding(ledgerName(search.trim()));
                  }}
                  className={chip(false)}
                >
                  {t("entityNo")}
                </button>
              </NewQuestion>
            )}

            {/* an entity: which one, its own form opening */}
            {asking === "which" && (
              <NewQuestion question={t("whichEntity")} onCancel={() => setAsking(null)}>
                {ENTITIES.map((e) => (
                  <button key={e} type="button" onClick={() => setEntityForm({ entity: e, id: "new" })} className={chip(false)}>
                    {t(`entities.${e}`)}
                  </button>
                ))}
              </NewQuestion>
            )}

            {/* not an entity: just its name */}
            {adding !== null && (
              <div className="flex w-full flex-col gap-1">
                <div className="flex w-full flex-col gap-2 sm:flex-row">
                  <input
                    autoFocus
                    value={adding}
                    maxLength={150}
                    onChange={(e) => {
                      setAddError(null);
                      setAdding(ledgerName(e.target.value));
                    }}
                    onKeyDown={(e) => e.key === "Enter" && useNew()}
                    placeholder={t("ledgerName")}
                    aria-invalid={!!addError || undefined}
                    className={cn("min-h-11 min-w-0 flex-1 px-3 text-base", fieldClass(!!addError))}
                  />
                  <button
                    type="button"
                    onClick={useNew}
                    className="min-h-11 w-full shrink-0 rounded-control bg-chestnut px-3 text-sm font-semibold text-ivory sm:w-auto"
                  >
                    {tp("useNew")}
                  </button>
                </div>
                {addError && <p className="text-sm text-danger">{t(addError === "used" ? "errors.taken" : "missing.name")}</p>}
              </div>
            )}
          </div>
        </div>
      )}

      {/* an existing one, alone: Edit for an entity's details or a ledger the admin named (built-in ones keep their
          names), and Change */}
      {picked && (
        <>
          <PickedCard
            aside={<span className="shrink-0 text-sm">{th(picked.head)}</span>}
            onEdit={
              entityOf(picked)
                ? () => setEntityForm({ entity: entityOf(picked)!, id: picked.referenceId! })
                : picked.custom
                  ? () => setEditingName((on) => !on)
                  : undefined
            }
            onChange={change}
          >
            <span className="min-w-0 flex-1 truncate font-semibold">{nameOf(picked)}</span>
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

      {/* a new one: its name, the head it's made under and "new" beside, with Change */}
      {made && (
        <PickedCard
          aside={
            <span className="flex shrink-0 flex-col items-end text-sm">
              <span>{made.head && th(made.head)}</span>
              <span className="text-xs opacity-80">{tp("new")}</span>
            </span>
          }
          onChange={change}
        >
          <span className="min-w-0 flex-1 truncate font-semibold">{made.name}</span>
        </PickedCard>
      )}

      {/* the entity's own form, as Entities has it */}
      {entityForm?.entity === "party" && (
        <PartySheet
          partyId={entityForm.id}
          type="none"
          startTypes={[]}
          onClose={() => setEntityForm(null)}
          onSaved={(p) => void entitySaved(p.id)}
        />
      )}
      {entityForm?.entity === "landlord" && (
        <LandlordSheet landlordId={entityForm.id} onClose={() => setEntityForm(null)} onSaved={(id) => void entitySaved(id)} />
      )}
      {entityForm?.entity === "lender" && (
        <LenderForm
          id={entityForm.id}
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

// a question about the new ledger, its answers as chips, and Cancel to go back to + New ledger
function NewQuestion({ question, onCancel, children }: { question: string; onCancel: () => void; children: React.ReactNode }) {
  const { t } = useOtherEntry();
  return (
    <div className="flex w-full flex-col gap-2">
      <p className="text-sm font-semibold">{question}</p>
      <div className="flex flex-wrap items-center gap-2">
        {children}
        <button type="button" onClick={onCancel} className="min-h-11 px-3 text-sm font-semibold underline underline-offset-2">
          {t("cancel")}
        </button>
      </div>
    </div>
  );
}

// a bank or NBFC's form: a new one, or the picked one's details (found in the list)
function LenderForm({ id, onClose, onSaved }: { id: string | "new"; onClose: () => void; onSaved: (id: string) => void }) {
  const { lenders } = useLenders(true);
  const lender = id === "new" ? null : lenders?.find((l) => l.id === id);
  if (id !== "new" && !lender) return null;
  return <LenderSheet lender={lender ?? null} onClose={onClose} onSaved={onSaved} />;
}
