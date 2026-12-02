"use client";

import { Plus, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { ClearButton } from "~/components/ui/clear-button";
import { MicButton } from "~/components/ui/mic-button";
import { fieldClass } from "~/components/ui/card-form";
import { ADD_ON_IVORY, PICK_LIST, PICK_NEW, PICK_ROW, PICK_SEARCH, PICK_TWO_COLUMNS } from "~/components/ui/page-styles";
import { cn } from "~/lib/utils";

import { SignedAmount } from "../../account/signed-amount";
import { HeadEdit } from "../pickers/ledger-picker";
import { chip, fieldRow } from "../shared/form-basics";
import { PickedCard } from "../shared/picked-card";
import { type NewLedger, useOtherEntry } from "./state";

// the six heads a new ledger can sit under (one under Profit or Loss counts in the worked-out result)
const HEADS = ["asset", "liability", "income", "expense", "profit", "loss"] as const;

// a new ledger's name: letters, digits, spaces and & . - ( ) / only, up to 150 (ledgers.name)
const ledgerName = (raw: string) => raw.replace(/[^\p{L}\p{N} &.\-()/]/gu, "").replace(/\s{2,}/g, " ").slice(0, 150);

// one side of the entry, searched right in the card as a payment's Paid to is: the search box, the matches under it
// (two columns on a wide screen) with + New ledger as the last row. Picked: it shows alone with Edit (a ledger the admin
// named) and Change. New: its name with Change, and the head it sits under below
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
  const [adding, setAdding] = useState<string | null>(null);
  const [addTried, setAddTried] = useState(false);
  const [editing, setEditing] = useState(false);

  const picked = ledgers?.find((l) => l.id === value);
  const listing = !picked && !made;

  // the matches: any but the other side's, by name
  const q = search.trim().toLowerCase();
  const shown = (ledgers ?? [])
    .filter((l) => l.id !== except && (q === "" || nameOf(l).toLowerCase().includes(q)))
    .sort((a, b) => nameOf(a).localeCompare(nameOf(b)));

  // starts the choice again: the search back, nothing picked or made
  const change = () => {
    setEditing(false);
    setSearch("");
    setAdding(null);
    onMade(null);
    onPick(null);
  };

  // the new ledger's name, used once typed (empty: the box goes red)
  const useNew = () => {
    if (adding === null || adding.trim() === "") return setAddTried(true);
    onPick(null);
    onMade({ name: adding.trim(), head: null });
    setAdding(null);
    setAddTried(false);
  };

  return (
    <div className="flex flex-col gap-3">
      {/* the search, only while choosing */}
      {listing && (
        <label className={cn(PICK_SEARCH, fieldClass(tried))}>
          <Search className="size-4 shrink-0" aria-hidden />
          <input
            type="search"
            autoFocus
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

      {/* the matches, each its name with its head under it and its balance on the right; + New ledger last */}
      {listing && (
        <div className={cn(PICK_LIST, PICK_TWO_COLUMNS)}>
          {shown.map((l) => (
            <button key={l.id} type="button" onClick={() => onPick(l.id)} className={PICK_ROW}>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-semibold">{nameOf(l)}</span>
                <span className="text-xs opacity-70">{th(l.head)}</span>
              </span>
              {l.balance.today.amount !== 0 && <SignedAmount balance={l.balance.today} head={l.head} className="shrink-0 text-sm" />}
            </button>
          ))}
          {shown.length === 0 && <p className="col-span-full px-1 py-2 text-sm">{t("noLedger")}</p>}

          <div className={PICK_NEW}>
            {adding !== null ? (
              <div className="flex w-full flex-col gap-2 sm:flex-row">
                <input
                  autoFocus
                  value={adding}
                  maxLength={150}
                  onChange={(e) => {
                    setAddTried(false);
                    setAdding(ledgerName(e.target.value));
                  }}
                  onKeyDown={(e) => e.key === "Enter" && useNew()}
                  placeholder={t("ledgerName")}
                  aria-invalid={(addTried && adding.trim() === "") || undefined}
                  className={cn("min-h-11 min-w-0 flex-1 px-3 text-base", fieldClass(addTried && adding.trim() === ""))}
                />
                <button
                  type="button"
                  onClick={useNew}
                  className="min-h-11 w-full shrink-0 rounded-control bg-chestnut px-3 text-sm font-semibold text-ivory sm:w-auto"
                >
                  {tp("useNew")}
                </button>
              </div>
            ) : (
              <button type="button" onClick={() => setAdding(ledgerName(search.trim()))} className={ADD_ON_IVORY}>
                <Plus className="size-4" aria-hidden /> {t("addLedger")}
              </button>
            )}
          </div>
        </div>
      )}

      {/* an existing one, alone: Edit for a ledger the admin named (built-in ones keep theirs), and Change */}
      {picked && (
        <>
          <PickedCard
            aside={<span className="shrink-0 text-sm">{th(picked.head)}</span>}
            onEdit={picked.custom ? () => setEditing((on) => !on) : undefined}
            onChange={change}
          >
            <span className="min-w-0 flex-1 truncate font-semibold">{nameOf(picked)}</span>
          </PickedCard>
          {editing && (
            <HeadEdit
              ledgerId={picked.id}
              name={nameOf(picked)}
              onSaved={() => {
                setEditing(false);
                refreshLedgers();
              }}
              onCancel={() => setEditing(false)}
            />
          )}
        </>
      )}

      {/* a new one: its name with Change, then the head it sits under */}
      {made && (
        <>
          <PickedCard aside={<span className="shrink-0 text-sm">{tp("new")}</span>} onChange={change}>
            <span className="min-w-0 flex-1 truncate font-semibold">{made.name}</span>
          </PickedCard>
          <div className={fieldRow}>
            <span>{t("head")}</span>
            <div role="radiogroup" aria-label={t("head")} className="flex flex-wrap gap-2">
              {HEADS.map((h) => (
                <button
                  key={h}
                  type="button"
                  role="radio"
                  aria-checked={made.head === h}
                  aria-invalid={(tried && !made.head) || undefined}
                  onClick={() => onMade({ ...made, head: h })}
                  className={cn(chip(made.head === h), tried && !made.head && "border-danger")}
                >
                  {th(h)}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
