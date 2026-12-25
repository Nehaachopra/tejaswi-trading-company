"use client";

import { Pencil, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { Fragment, useState } from "react";

import { dayInWords } from "~/components/ui/date-input";
import { ADD_ON_IVORY, ICON_BUTTON } from "~/components/ui/page-styles";
import { Sheet } from "~/components/ui/sheet";
import { rupees } from "~/lib/format";
import { cn } from "~/lib/utils";

import { indiaDay } from "../../account/balance";
import { useLoanDueAside } from "../loans/loan-due-aside";
import { LoanTermsEdit } from "../loans/loan-terms-edit";
import { OldLoanWho } from "../loans/old-loan-form";
import { LedgerSearch } from "../pickers/ledger-picker";
import { FailNote } from "../shared/bank-mode";
import { PartyEditor } from "../shared/party-editor";
import { NewPartyDetails } from "./received-from";
import { type Loan } from "./shared";
import { useReceiptEntry } from "./state";

// a loan repaid: the borrower, never one of their loans, searched as a loan received's lender is. Once picked, their
// loans show under them, oldest first (what comes in settles them in that order), each with Edit loan terms. A loan
// from before the app is added right here, with its borrower
export function BorrowerCards() {
  const {
    isAdmin,
    t,
    tc,
    locale,
    loan,
    loans,
    loansFailed,
    retryLoans,
    from,
    setFrom,
    borrowerLoans,
    addingOldLoan,
    setAddingOldLoan,
    oldLoan,
    editingFrom,
    setEditingFrom,
    partyEdit,
    setPartyEdit,
    setTermsEdits,
    movesOn,
    editing,
    tried,
    setTried,
  } = useReceiptEntry();
  const tl = useTranslations("transactions.loan");
  const tpf = useTranslations("accounts.party.form");
  const tf = useTranslations("transactions.receipt.form");
  const ts = useTranslations("transactions.sale");
  const loanDueOf = useLoanDueAside("loanGiven", true);
  // the loan whose terms are being changed, in its popup card
  const [termsOf, setTermsOf] = useState<Loan | null>(null);

  // an old loan: who on this stage (Change back to the borrowers); its amount and terms on Loan terms
  if (addingOldLoan) {
    return (
      <OldLoanWho
        loan={oldLoan}
        tried={tried}
        hold={{ kept: partyEdit, keep: setPartyEdit }}
        newPartyDetails={(draft, setDraft, match, pickMatch) => (
          <NewPartyDetails draft={draft} setDraft={setDraft} match={match} pickMatch={pickMatch} />
        )}
        onChange={() => setAddingOldLoan(false)}
        markTried={() => setTried(true)}
      />
    );
  }

  // their loans by financial year (April to March, 2025–26), oldest first
  const fyOf = (d: string) => {
    const [y, m] = indiaDay(new Date(d)).split("-").map(Number) as [number, number];
    return m >= 4 ? y : y - 1;
  };
  const years = [...new Set(borrowerLoans.map((l) => fyOf(l.dated)))].map((fy) => {
    return {
      label: `${fy}–${String((fy + 1) % 100).padStart(2, "0")}`,
      loans: borrowerLoans.filter((l) => fyOf(l.dated) === fy),
    };
  });
  // a day as its day and short month, in India (3 Apr)
  const dayMonth = (d: string) =>
    new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "Asia/Kolkata" }).format(new Date(d));

  // the borrower: searched as a loan received's lender is (chips, what they owe beside each), only those with open loans
  // we gave; + Old loan last. Picked: alone, Edit (their details) and Change, their loans under them
  const owing = new Set((loans ?? []).map((l) => l.partyId));
  return (
    <div className="flex flex-col gap-3">
      <LedgerSearch
        scrollChips
        purpose="receipt"
        receiptKind="loanReturned"
        value={from?.kind === "ledger" ? from : null}
        onChange={(c) => {
          setFrom(c);
          if (c?.kind === "ledger") movesOn();
        }}
        canAdd={false}
        only={(l) => l.referenceId !== null && owing.has(l.referenceId)}
        besideNew={
          isAdmin && !editing ? (
            <button
              type="button"
              onClick={() => {
                oldLoan.reset();
                setAddingOldLoan(true);
              }}
              className={ADD_ON_IVORY}
            >
              <Plus className="size-4" aria-hidden /> {tc("oldLoan")}
            </button>
          ) : undefined
        }
        onEdit={isAdmin && from?.kind === "ledger" && from.ledger.party ? () => setEditingFrom(true) : undefined}
        // an edit (History): the borrower stays, only their details change
        locked={editing}
        asideOf={loanDueOf}
        placeholder={tc("hints.from")}
      />

      {/* their open loans, oldest first, as the Source table: Given on, Interest / year (when it's due back under it),
          Amount (what's left on it, red when overdue) and Actions (Edit loan terms) */}
      {loan && (
        // (each column a fixed share, the same on a phone and a desktop; every one stays inside it: words wrap, the
        // amount between digits only when it can't fit)
        <ul className="grid grid-cols-[minmax(0,3fr)_minmax(0,2.5fr)_minmax(0,3fr)_auto] gap-x-3 border-b border-chestnut/15 text-sm">
          <li className="col-span-4 grid grid-cols-subgrid border-b border-chestnut/15 pb-1 text-xs font-semibold">
            <span className="break-words opacity-60">{tc("oldLoanGiven")}</span>
            <span className="min-w-0 break-words opacity-60 sm:text-right">{tf("loansTable.interest")}</span>
            <span className="min-w-0 break-words text-right opacity-60">{tf("loansTable.amount")}</span>
            <span className="text-center opacity-60">{ts("anyBrand.actions")}</span>
          </li>
          {years.map((y) => (
            <Fragment key={y.label}>
              {/* the financial year, as a ledger's month: a tinted bar with its name */}
              <li className="col-span-4 bg-[color-mix(in_srgb,var(--color-ivory)_90%,var(--color-chestnut))] px-3 py-1.5 text-xs font-semibold">
                {y.label}
              </li>
              {y.loans.map((l) => (
                <li key={l.id} className="col-span-4 grid min-h-12 grid-cols-subgrid items-center py-1.5 [&+&]:border-t [&+&]:border-chestnut/15">
                  {/* the day and month (the year is the heading's) */}
                  <span className="min-w-0 break-words">{dayMonth(l.dated)}</span>
                  {/* (from a tablet on, on the right beside the amount) */}
                  <span className="min-w-0 break-words sm:text-right">
                    {l.interestRate !== null && <span className="block">{`${l.interestRate}%`}</span>}
                    {l.dueOn && <span className="block text-xs opacity-70">{tc("dueBy", { day: dayInWords(l.dueOn, locale) })}</span>}
                  </span>
                  <span className={cn("tabular min-w-0 break-all text-right font-heading text-lg font-bold max-sm:text-base", l.overdue && "text-danger")}>
                    {rupees(l.left)}
                  </span>
                  {isAdmin ? (
                    <button
                      type="button"
                      onClick={() => setTermsOf(l)}
                      aria-label={tl("editTerms")}
                      title={tl("editTerms")}
                      aria-haspopup="dialog"
                      className={`${ICON_BUTTON} size-10`}
                    >
                      <Pencil className="size-4" aria-hidden />
                    </button>
                  ) : (
                    <span />
                  )}
                </li>
              ))}
            </Fragment>
          ))}
        </ul>
      )}
      {loansFailed && <FailNote text={t("loansFailed")} retry={retryLoans} />}

      {/* a loan's terms, in a popup card: kept, saved only with the receipt */}
      {termsOf && (
        <Sheet popup open title={tl("editTerms")} closeLabel={tpf("close")} onClose={() => setTermsOf(null)}>
          <div className="@container flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-5">
            <LoanTermsEdit
              loan={termsOf}
              stageLook
              onCancel={() => setTermsOf(null)}
              onHold={(held) => {
                setTermsEdits((d) => ({ ...d, [termsOf.id]: held }));
                setTermsOf(null);
              }}
              onSaved={() => setTermsOf(null)}
            />
          </div>
        </Sheet>
      )}

      {/* their details, in the popup card as a loan received's lender's: personal details with Next, then the billing
          address with Save; kept till the receipt's Save (an edit, from History, only shows their name and phone) */}
      {editingFrom && from?.kind === "ledger" && from.ledger.party && (
        <PartyEditor
          rows
          popup
          stepped
          noShipping
          fixedPersonal={editing}
          hold={{ kept: partyEdit, keep: setPartyEdit }}
          ledger={from.ledger}
          setLedger={(ledger) => setFrom({ kind: "ledger", ledger })}
          close={() => setEditingFrom(false)}
        />
      )}
    </div>
  );
}
