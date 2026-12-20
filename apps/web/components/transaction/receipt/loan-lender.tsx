"use client";

import { MapPin, Plus, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { fieldClass } from "~/components/ui/card-form";
import { ClearButton } from "~/components/ui/clear-button";
import { MicButton } from "~/components/ui/mic-button";
import {
  ADD_ON_IVORY,
  PICK_LIST,
  PICK_NEW,
  PICK_ROW,
  PICK_SEARCH,
  PICK_TWO_COLUMNS,
} from "~/components/ui/page-styles";
import { RequiredMark } from "~/components/ui/required-mark";
import { titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";
import { useLenders } from "~/providers/entities";

import { emptyDraft as emptyParty, SECTION_TITLE } from "../../account/party/party-fields";
import { type BankLender, emptyLender } from "../loans/lender-fields";
import { useLoanDueAside } from "../loans/loan-due-aside";
import { LenderDetailForm } from "../other/lender-detail-form";
import { faceOf } from "../other/ledger-search";
import { PartyDetailForm } from "../other/party-detail-form";
import { type PendingEntity } from "../other/pending-entity";
import { LedgerSearch } from "../pickers/ledger-picker";
import { PartyFace } from "../pickers/party-finder";
import { pickRow } from "../shared/form-basics";
import { NameAndType } from "../shared/name-and-type";
import { PartyEditor } from "../shared/party-editor";
import { PickedCard } from "../shared/picked-card";
import { PlacePicker } from "../shared/place-picker";
import { LENDERS } from "./shared";
import { useReceiptEntry } from "./state";

// a loan received, who gave it, as Others asks a lender: Lender type (Bank, NBFC or Individual) as an accordion, then
// under Account that type's lenders searched and listed with + New lender last, its form Others' own popup. A new one
// is made with the receipt. (An edit: who lent it stays, so no Lender type, and the picked one has no Change)
export function LoanTakenFrom() {
  const {
    lender,
    setLender,
    setBankLender,
    setPendingLender,
    setPendingParty,
    setFrom,
    setNewParty,
    tried,
    editing,
    bankLoan,
  } = useReceiptEntry();
  const t = useTranslations("transactions.other");
  const tl = useTranslations("transactions.loan");
  // another type: everything picked or added under the one before starts again
  const pickType = (l: (typeof LENDERS)[number]) => {
    if (l === lender) return;
    setLender(l);
    setBankLender(emptyLender());
    setPendingLender(null);
    setPendingParty(null);
    setFrom(null);
    setNewParty(emptyParty());
  };
  return (
    <div className="flex flex-col gap-3">
      {!editing && (
        <div className="grid grid-cols-1 items-start gap-x-6 gap-y-3 sm:grid-cols-2">
          <div className={pickRow}>
            <span>
              {t("lenderType")}
              <RequiredMark />
            </span>
            <PlacePicker
              label={t("lenderType")}
              places={LENDERS.map((k) => ({ id: k, name: tl(`lenders.${k}`), disabled: false }))}
              value={lender}
              onPick={pickType}
              invalid={tried && lender === null}
            />
          </div>
        </div>
      )}
      {lender && <h3 className={cn(SECTION_TITLE, "pt-2")}>{t("accountHeading")}</h3>}
      {bankLoan && <BankLenderAccount key={bankLoan} type={bankLoan} />}
      {lender === "individual" && <IndividualAccount />}
    </div>
  );
}

// a bank's or NBFC's: that type's lenders searched (name and branch), + New lender last opening Others' lender popup.
// Picked or added: alone, its name with its type (and "New") in chips and its branch under it, Edit and Change
function BankLenderAccount({ type }: { type: BankLender }) {
  const {
    bankLender,
    setBankLender,
    pendingLender,
    setPendingLender,
    tried,
    editing,
    isAdmin,
    movesOn,
    lenderEdit,
    setLenderEdit,
  } = useReceiptEntry();
  const t = useTranslations("transactions.other");
  const tc = useTranslations("common");
  const tl = useTranslations("transactions.loan");
  const { lenders } = useLenders(false);
  const [search, setSearch] = useState("");
  // its popup: a new one, the one added and not saved yet, or the picked one's details
  const [form, setForm] = useState<"new" | "pending" | "picked" | null>(null);
  const picked = bankLender.picked;
  const added = !picked && bankLender.adding && pendingLender !== null;

  // a picked one's details saved in its popup: it shows as it now reads
  // (an edit's changes, kept till its Save, stay as typed)
  useEffect(() => {
    if (!picked || lenderEdit) return;
    const now = lenders?.find((l) => l.id === picked.id);
    if (now && (now.name !== picked.name || now.branch !== picked.branch))
      setBankLender((d) => ({ ...d, picked: now }));
  }, [lenders, picked, setBankLender, lenderEdit]);

  const q = search.trim().toLowerCase();
  const shown = (lenders ?? [])
    .filter(
      (l) =>
        l.type === type && (q === "" || `${l.name} ${l.branch ?? ""}`.toLowerCase().includes(q)),
    )
    .sort((a, b) => a.name.localeCompare(b.name));

  // starts the choice again: the search back, nothing picked or added (the loan's account and EMI kept)
  const change = () => {
    setSearch("");
    setPendingLender(null);
    setBankLender((d) => ({ ...emptyLender(), account: d.account, emi: d.emi }));
  };
  // a new one from the popup: kept as typed, shown as picked, made only with the receipt
  const madeIt = (p: PendingEntity) => {
    if (p.input.kind !== "lender") return;
    const l = p.input.lender;
    setPendingLender(p);
    setBankLender((d) => ({
      ...emptyLender(),
      adding: true,
      named: true,
      name: l.name,
      branch: l.branch ?? "",
      pan: l.pan ?? "",
      account: d.account,
      emi: d.emi,
    }));
    setForm(null);
  };
  // the name and branch, as the card shows them
  const name = picked ? picked.name : bankLender.name;
  const branch = picked ? picked.branch : bankLender.branch;

  return (
    <div className="flex flex-col gap-3">
      {picked || added ? (
        <PickedCard
          onEdit={isAdmin ? () => setForm(picked ? "picked" : "pending") : undefined}
          onChange={editing ? undefined : change}
        >
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <NameAndType
              name={titleCase(name)}
              type={[tl(`lenders.${type}`)]}
              tag={added ? t("newTag") : undefined}
              scrollChips
            />
            {branch && (
              <span className="flex items-center gap-1 text-xs">
                <MapPin className="size-3.5 shrink-0" aria-hidden />
                <span className="min-w-0 truncate">{titleCase(branch)}</span>
              </span>
            )}
          </span>
        </PickedCard>
      ) : (
        <>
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
              <ClearButton
                onClear={() => setSearch("")}
                label={tc("clearSearch")}
                surface="ivory"
              />
            )}
            <MicButton onText={setSearch} />
          </label>
          {/* each its name with its branch under it, as Others lists them; + New lender last */}
          <div className={cn(PICK_LIST, PICK_TWO_COLUMNS)}>
            {shown.map((l) => (
              <button
                key={l.id}
                type="button"
                onClick={() => {
                  setPendingLender(null);
                  setBankLender((d) => ({
                    ...emptyLender(),
                    picked: l,
                    account: d.account,
                    emi: d.emi,
                  }));
                  movesOn();
                }}
                className={PICK_ROW}
              >
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate font-semibold">{titleCase(l.name)}</span>
                  {l.branch && (
                    <span className="flex items-center gap-1 text-xs">
                      <MapPin className="size-3.5" aria-hidden /> {titleCase(l.branch)}
                    </span>
                  )}
                </span>
              </button>
            ))}
            {shown.length === 0 && (
              <p className="col-span-full px-1 py-2 text-sm">
                {t(q === "" ? "noneYet" : "noLedger")}
              </p>
            )}
            {isAdmin && (
              <div className={PICK_NEW}>
                <button type="button" onClick={() => setForm("new")} className={ADD_ON_IVORY}>
                  <Plus className="size-4" aria-hidden /> {t("addEntity.lender")}
                </button>
              </div>
            )}
          </div>
        </>
      )}

      {/* the picked one's details, changed in a popup card and saved at once, as an individual's are. An edit: the name
          only shown, the changes kept and saved with the edit */}
      {form === "picked" && picked && (
        <LenderDetailForm
          type={type}
          // (its kind stays: no "Who gave the loan" row)
          typeFixed
          lenderId={picked.id}
          fixedName={editing}
          pending={editing && lenderEdit ? { type, name: lenderEdit.name, branch: lenderEdit.branch, pan: lenderEdit.pan } : undefined}
          onClose={() => setForm(null)}
          onSaved={() => setForm(null)}
          onEditDraft={
            editing
              ? (edited) => {
                  if (edited.input.kind !== "lender") return false;
                  const l = edited.input.lender;
                  setLenderEdit({ id: picked.id, name: l.name, branch: l.branch ?? "", pan: l.pan ?? "" });
                  // the card reads as changed
                  setBankLender((d) => (d.picked ? { ...d, picked: { ...d.picked, branch: l.branch || null, pan: l.pan || null } } : d));
                  return true;
                }
              : undefined
          }
        />
      )}

      {/* Others' lender popup: a new one (or the one added, as typed) handed back to be made with the receipt */}
      {(form === "new" || form === "pending") && (
        <LenderDetailForm
          type={type}
          pending={form === "pending" && pendingLender ? (pendingLender.draft as never) : undefined}
          onClose={() => setForm(null)}
          onSaved={() => setForm(null)}
          onDraft={madeIt}
        />
      )}
    </div>
  );
}

// an individual's (a party lending to us): parties searched, each with what's left on their loans to us, + New lender
// last opening Others' party popup. One added shows as picked, "New" in its chips, Edit and Change
function IndividualAccount() {
  const {
    isAdmin,
    tc: tcf,
    from,
    setFrom,
    pendingParty,
    setPendingParty,
    editingFrom,
    setEditingFrom,
    movesOn,
    editing,
    partyEdit,
    setPartyEdit,
  } = useReceiptEntry();
  const t = useTranslations("transactions.other");
  const tl = useTranslations("transactions.loan");
  const loanDueOf = useLoanDueAside("loanTaken", true);
  // the party popup: a new one, or the one added and not saved yet
  const [form, setForm] = useState<"new" | "pending" | null>(null);
  const added = from?.kind === "party" && pendingParty !== null ? pendingParty : null;

  // a new one from the popup: kept as typed, shown as picked, made only with the receipt
  const madeIt = (p: PendingEntity) => {
    setPendingParty(p);
    setFrom({ kind: "party" });
    setForm(null);
  };
  const change = () => {
    setPendingParty(null);
    setFrom(null);
  };

  return (
    <div className="flex flex-col gap-3">
      {added ? (
        <PickedCard onEdit={() => setForm("pending")} onChange={change}>
          <PartyFace
            {...faceOf(added)}
            types={[]}
            labels={[tl("lenders.individual")]}
            tag={t("newTag")}
            scrollChips
          />
        </PickedCard>
      ) : (
        <LedgerSearch
          scrollChips
          purpose="receipt"
          receiptKind="loanTaken"
          value={from?.kind === "ledger" ? from : null}
          onChange={(c) => {
            setFrom(c);
            if (c?.kind === "ledger") movesOn();
          }}
          canAdd={false}
          besideNew={
            isAdmin && !editing ? (
              <button type="button" onClick={() => setForm("new")} className={ADD_ON_IVORY}>
                <Plus className="size-4" aria-hidden /> {t("addEntity.lender")}
              </button>
            ) : undefined
          }
          onEdit={
            isAdmin && from?.kind === "ledger" && from.ledger.party
              ? () => setEditingFrom(true)
              : undefined
          }
          // an edit (History): who lent it stays, only their details change
          locked={editing}
          asideOf={loanDueOf}
          placeholder={tcf("hints.from")}
        />
      )}

      {/* a picked party's details, changed in a popup card */}
      {editingFrom && from?.kind === "ledger" && from.ledger.party && (
        <PartyEditor
          rows
          popup
          // personal details with Next, then the address with Save
          stepped
          // (a lender: a billing address only, nothing shipped to them)
          noShipping
          // an edit: their name and phone only shown, the changes kept and saved with the edit
          fixedPersonal={editing}
          hold={editing ? { kept: partyEdit, keep: setPartyEdit } : null}
          ledger={from.ledger}
          setLedger={(ledger) => setFrom({ kind: "ledger", ledger })}
          close={() => setEditingFrom(false)}
        />
      )}

      {/* Others' party popup: Save hands the new one back, made with the receipt; Use them picks one already saved */}
      {form && (
        <PartyDetailForm
          transporter={false}
          pending={form === "pending" && pendingParty ? (pendingParty.draft as never) : undefined}
          onClose={() => setForm(null)}
          onSaved={() => setForm(null)}
          onDraft={madeIt}
          onUse={(_id, ledger) => {
            setPendingParty(null);
            setFrom({ kind: "ledger", ledger });
            setForm(null);
            movesOn();
          }}
        />
      )}
    </div>
  );
}
