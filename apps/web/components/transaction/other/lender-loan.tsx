"use client";

import { IndianRupee, Plus, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { ClearButton } from "~/components/ui/clear-button";
import { FieldMessage } from "~/components/ui/field-message";
import { DateInput } from "~/components/ui/date-input";
import { MicButton } from "~/components/ui/mic-button";
import { NumberInput } from "~/components/ui/number-input";
import { RequiredMark } from "~/components/ui/required-mark";
import { Sheet } from "~/components/ui/sheet";
import { fieldClass } from "~/components/ui/card-form";
import {
  ADD_ON_IVORY,
  PICK_LIST,
  PICK_NEW,
  PICK_ROW,
  PICK_SEARCH,
  PICK_TWO_COLUMNS,
} from "~/components/ui/page-styles";
import { rupees } from "~/lib/format";
import { wordsToNumber } from "~/lib/number-words";
import { cn } from "~/lib/utils";
import { useOpenLoansOf } from "~/providers/dues";

import { SECTION_TITLE } from "../../account/party/party-fields";
import { emptyLoan, type LoanDraft, loanInput, loanProblems, LoanTerms } from "../loans/loan-terms";
import { fieldRow, input, pickRow } from "../shared/form-basics";
import { PickedCard } from "../shared/picked-card";
import { PlacePicker } from "../shared/place-picker";
import { indiaDay } from "../../account/balance";
import { useEditingId } from "./editing";

const ACCOUNT_MAX = 30;
const ACCOUNT_RE = /^[A-Z0-9/-]+$/;

// a lender's loan as Others asks it: its account there, then interest (rate, how often, due back by) or EMIs
export type LenderLoanDraft = {
  // an individual's (a party lending to us): no account and interest only, as a receipt's loan from one
  individual: boolean;
  account: string;
  // none until picked: no terms show before it
  repayment: "interest" | "emi" | null;
  terms: LoanDraft;
  dueOn: string;
  emi: string;
  emiCount: string;
  // Save tapped under the terms: they fold away (Edit terms on the lender opens them again); `before`, while they're
  // open again, is how they were, given back by Cancel. Kept in the form only: nothing is saved before the entry is
  saved: boolean;
  before: LenderLoanDraft | null;
};

export const emptyLenderLoan = (individual = false): LenderLoanDraft => ({
  individual,
  account: "",
  repayment: individual ? "interest" : null,
  // nothing picked to start with
  terms: emptyLoan(),
  dueOn: "",
  emi: "",
  emiCount: "",
  saved: false,
  before: null,
});

// what's wrong with it, field by field (`from`: the day it was taken, never due back before it)
export const lenderLoanProblems = (d: LenderLoanDraft, from: string) => {
  const terms = loanProblems(d.terms);
  return {
    account: !d.individual && !ACCOUNT_RE.test(d.account),
    repayment: d.repayment === null,
    rate: d.repayment === "interest" && terms.rate,
    frequency: d.repayment === "interest" && terms.frequency,
    dueOn: d.repayment === "interest" && d.dueOn !== "" && from !== "" && d.dueOn < from,
    emi: d.repayment === "emi" && !(Number(d.emi) > 0),
    emiCount: d.repayment === "emi" && !(Number(d.emiCount) > 0),
  };
};
export const lenderLoanOk = (d: LenderLoanDraft, from: string) =>
  !Object.values(lenderLoanProblems(d, from)).some(Boolean);

// as the API takes it
export const lenderLoanInput = (d: LenderLoanDraft) =>
  d.repayment === "emi"
    ? {
        loanAccountNumber: d.individual ? null : d.account,
        interestRate: null,
        frequency: null,
        dueOn: null,
        emiAmount: Number(d.emi),
        emiCount: Number(d.emiCount),
      }
    : {
        loanAccountNumber: d.individual ? null : d.account,
        ...loanInput(d.terms),
        dueOn: d.dueOn || null,
        emiAmount: null,
        emiCount: null,
      };

// a lender debited: the loan it settles, one still open or one from before the app added here
// (one added: `saved` and `before` as a new loan's terms have them)
export type SettleDraft = {
  dueId: string | null;
  left: number;
  adding: boolean;
  amount: string;
  dated: string;
  loan: LenderLoanDraft;
  saved: boolean;
  before: SettleDraft | null;
  // a picked loan's terms: open under it (Edit terms), and changed (kept in `loan`, sent with the entry)
  termsOpen: boolean;
  termsEdited: boolean;
  // a picked loan's day it was taken or given: the entry is never before it
  taken: string;
};

export const emptySettle = (individual = false): SettleDraft => ({
  dueId: null,
  left: 0,
  adding: false,
  amount: "",
  dated: "",
  loan: emptyLenderLoan(individual),
  saved: false,
  before: null,
  termsOpen: false,
  termsEdited: false,
  taken: "",
});

// an old loan added here: what's left, when it was taken (on or before the entry's day), its account and terms
export const oldLoanOk = (d: SettleDraft, day: string) =>
  Number(d.amount) > 0 && d.dated !== "" && d.dated <= day && lenderLoanOk(d.loan, d.dated);

export const settleOk = (d: SettleDraft, day: string) =>
  (d.dueId !== null && !d.termsOpen) || (d.adding && d.saved && oldLoanOk(d, day));

// whether a bank's or NBFC's loan account number is one of its open loans' (`but`: the loan whose terms are being
// changed). The save checks every loan it ever had
const accountUsed = (
  loans: { id: string; lenderId: string | null; loanAccountNumber: string | null }[] | undefined,
  lenderId: string | null,
  account: string,
  but: string | null = null,
) =>
  lenderId !== null &&
  account.trim() !== "" &&
  (loans ?? []).some(
    (l) => l.lenderId === lenderId && l.id !== but && (l.loanAccountNumber ?? "").toUpperCase() === account.trim().toUpperCase(),
  );

// a loan's terms in words, as its picked card shows them: its EMIs, or its rate and how often
export function useTermsText() {
  const tr = useTranslations("transactions.receipt.form");
  const tloan = useTranslations("transactions.loan");
  return (d: LenderLoanDraft) =>
    d.repayment === "emi"
      ? `${tr("repayments.emi")} ${rupees(Number(d.emi))} × ${d.emiCount}`
      : d.repayment === "interest"
        ? `${d.terms.rate}% ${d.terms.frequency ? tloan(`frequencies.${d.terms.frequency}`) : ""}`
        : "";
}

// a loan as its picked card shows it: its account (an individual's: its terms) with Interest or EMI in a chip beside,
// and its terms under it
function LoanFace({ title, kind, terms }: { title: string; kind: "interest" | "emi" | null; terms?: string }) {
  const t = useTranslations("transactions.other.loan");
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="flex items-center gap-2">
        <span className="min-w-0 truncate font-heading text-base font-bold">{title}</span>
        {kind && (
          <span className="shrink-0 rounded-control border border-current/40 px-1.5 py-0.5 text-xs">
            {t(`kinds.${kind}`)}
          </span>
        )}
      </span>
      {terms && <span className="text-xs">{terms}</span>}
    </span>
  );
}

// Cancel and Save under the terms, on the right (full width and stacked on a phone), and why Save didn't take
// (`nudge`: Next was tapped with everything filled in but not saved: Save outlined red, with why)
// a loan's terms, asked in a popup card over the form (not in it): closing it is Cancel
function TermsPopup({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const tc = useTranslations("common");
  return (
    <Sheet popup open title={title} closeLabel={tc("close")} onClose={onClose}>
      <div className="@container flex flex-col gap-3 px-5 py-5">{children}</div>
    </Sheet>
  );
}

function TermsButtons({
  onSave,
  wrong,
  nudge,
}: {
  onSave: () => void;
  wrong: string | null;
  nudge: boolean;
}) {
  const t = useTranslations("transactions.other");
  // Save alone, the popup's whole width (its × is the way out without saving)
  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        data-recheck
        onClick={onSave}
        className={cn(
          "min-h-11 w-full rounded-control bg-chestnut px-5 text-sm font-semibold text-ivory",
          nudge && "ring-2 ring-danger ring-offset-2 ring-offset-ivory",
        )}
      >
        {t("saveLoanTerms")}
      </button>
      {(wrong ?? nudge) && (
        <FieldMessage className="mt-0">{wrong ?? t("loan.saveFirst")}</FieldMessage>
      )}
    </div>
  );
}

// the most it can settle: what's left on the loan picked, or on the old one being added
export const settleCap = (d: SettleDraft) =>
  d.dueId !== null ? d.left : d.adding ? Number(d.amount) || 0 : 0;

// a box with ₹ at its left and the mic beside it, taking a number said
function RupeeBox({
  value,
  onChange,
  bad,
  id,
}: {
  value: string;
  onChange: (v: string) => void;
  bad: boolean;
  id?: string;
}) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="relative block min-w-0 flex-1">
        <IndianRupee
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2"
          aria-hidden
        />
        <NumberInput
          id={id}
          value={value}
          onChange={onChange}
          decimals={2}
          maxDigits={13}
          placeholder="0"
          aria-invalid={bad || undefined}
          className={cn(input(bad), "tabular pl-9 text-right")}
        />
      </span>
      <MicButton
        throughPauses
        onText={(said) => {
          const n = wordsToNumber(said);
          if (n !== null && n > 0) onChange(String(n));
        }}
      />
    </span>
  );
}

// the loan's account number, then Loan type (interest or EMIs), then its terms: the old-loan rows, two to a line
export function LenderLoanFields({
  draft,
  onChange,
  tried,
  from,
  afterAccount,
  taken = false,
  takenWhy,
}: {
  // the account number is one of the lender's other loans' (or the debit's loan's): red, with why under it
  taken?: boolean;
  takenWhy?: string;
  draft: LenderLoanDraft;
  onChange: (patch: Partial<LenderLoanDraft>) => void;
  tried: boolean;
  // the day it was taken: Due back by never before it
  from: string;
  // rows between the account and Loan type (an old loan's amount left and day taken)
  afterAccount?: React.ReactNode;
}) {
  const tl = useTranslations("transactions.lender");
  const tr = useTranslations("transactions.receipt.form");
  const tc = useTranslations("transactions.chat");
  const bad = lenderLoanProblems(draft, from);
  const show = (k: keyof typeof bad) => tried && bad[k];
  const to = useTranslations("transactions.other.loan");
  return (
    <div className="flex flex-col gap-3">
      {/* each on a whole row: the account number (capitals, digits, / and - only), anything after it, then Loan type */}
      <div className="grid items-start gap-y-3">
        {/* (an individual's loan has no account, and only interest: neither is asked) */}
        {!draft.individual && (
        <label className={fieldRow}>
          <span>
            {tl("account")}
            <RequiredMark />
          </span>
          <input
            value={draft.account}
            maxLength={ACCOUNT_MAX}
            autoCapitalize="characters"
            onChange={(e) =>
              onChange({ account: e.target.value.toUpperCase().replace(/[^A-Z0-9/-]/g, "") })
            }
            aria-invalid={show("account") || taken || undefined}
            className={cn(input(show("account") || taken), "tabular uppercase")}
          />
          {taken && <FieldMessage className="mt-0">{takenWhy ?? to("accountTaken")}</FieldMessage>}
        </label>
        )}
        {afterAccount}
        {/* how it's paid back: an accordion, nothing picked to start with */}
        {!draft.individual && (
        <div className={pickRow}>
          <span>
            {tr("loanType")}
            <RequiredMark />
          </span>
          <PlacePicker
            label={tr("loanType")}
            places={(["interest", "emi"] as const).map((r) => ({
              id: r,
              name: tr(`repayments.${r}`),
              disabled: false,
            }))}
            value={draft.repayment}
            onPick={(repayment) => onChange({ repayment })}
            invalid={show("repayment")}
          />
        </div>
        )}
      </div>

      {/* its terms, once the loan type is picked */}
      {draft.repayment === "emi" ? (
        // EMIs: the EMI and how many
        <div className="grid items-start gap-y-3">
          <label className={fieldRow}>
            <span>
              {tr("emiAmount")}
              <RequiredMark />
            </span>
            <RupeeBox value={draft.emi} onChange={(emi) => onChange({ emi })} bad={show("emi")} />
          </label>
          <label className={fieldRow}>
            <span>
              {tr("emiCount")}
              <RequiredMark />
            </span>
            <span className="flex min-w-0 items-center gap-2">
              <NumberInput
                value={draft.emiCount}
                onChange={(emiCount) => onChange({ emiCount })}
                maxDigits={3}
                max={600}
                placeholder="0"
                aria-invalid={show("emiCount") || undefined}
                className={cn(input(show("emiCount")), "tabular text-right")}
              />
              <MicButton
                throughPauses
                onText={(said) => {
                  const n = wordsToNumber(said);
                  if (n !== null && Number.isInteger(n) && n > 0 && n <= 600)
                    onChange({ emiCount: String(n) });
                }}
              />
            </span>
          </label>
        </div>
      ) : draft.repayment === "interest" ? (
        <>
          <LoanTerms
            draft={draft.terms}
            onChange={(patch) => onChange({ terms: { ...draft.terms, ...patch } })}
            tried={tried}
            oneToRow
          />
          {/* Due back by, on the app's calendar (its × takes it off) */}
          <div className="grid">
            <label className={fieldRow}>
              <span>{tc("q.dueOn")}</span>
              <DateInput
                value={draft.dueOn}
                min={from || undefined}
                onChange={(dueOn) => onChange({ dueOn })}
                calendar
                calendarBeside
                calendarInFlow
                clearLabel={tr("clearDueOn")}
                calendarLabel={tc("q.dueOn")}
                aria-invalid={bad.dueOn || undefined}
                className={input(bad.dueOn)}
              />
            </label>
          </div>
        </>
      ) : null}
    </div>
  );
}

// a lender credited: the new loan under the Loan terms heading, then Cancel and Save. Save (once it's right) folds it
// away, Edit terms on the lender opening it again; Cancel gives back what was saved (first time: empties it). Only
// the form keeps it: the loan is made when the entry is saved
export function NewLoanPart({
  lenderId = null,
  draft,
  onChange,
  tried,
  day,
  debitAccount = "",
}: {
  // the same lender debited: the account of the loan it settles, which this new loan can't have
  debitAccount?: string;
  // a picked bank or NBFC: its loans, whose account numbers the new one can't have
  lenderId?: string | null;
  draft: LenderLoanDraft;
  onChange: (patch: Partial<LenderLoanDraft>) => void;
  tried: boolean;
  day: string;
}) {
  const tr = useTranslations("transactions.receipt.form");
  const t = useTranslations("transactions.other");
  // Save tapped with something wrong: it shows in red
  const [mine, setMine] = useState(false);
  // the popup closed before its terms were ever saved: a button in the form opens it again
  const [closed, setClosed] = useState(false);
  const tl = useTranslations("transactions.other.loan");
  const tloan = useTranslations("transactions.loan");
  const termsText = useTermsText();
  // (an edit: never the loan the entry itself made)
  const editingId = useEditingId();
  const { loans: open } = useOpenLoansOf({ kind: "loanTaken", partyId: null, besides: editingId }, lenderId !== null);
  const loans = open?.filter((l) => l.transactionId !== editingId);
  // (the debit's loan's account: red, as one of its loans' is, with its own reason)
  const asDebit = debitAccount !== "" && draft.account.trim().toUpperCase() === debitAccount;
  const taken = accountUsed(loans, lenderId, draft.account) || asDebit;
  const takenWhy = asDebit ? t("errors.sameLoan") : tl("accountTaken");
  // saved: on its own card under the lender's, as a debited loan shows, its account and terms with Edit loan terms
  if (draft.saved)
    return (
      <div className="flex flex-col gap-3">
        <h3 className={cn(SECTION_TITLE, "pt-2")}>{tl("whichHeading")}</h3>
        <PickedCard
          more={{
            label: tloan("editTerms"),
            onClick: () => {
              setClosed(false);
              onChange({ saved: false, before: draft });
            },
          }}
        >
          {/* (an individual's has no account: its terms alone) */}
          {draft.individual ? (
            <LoanFace title={termsText(draft)} kind={draft.repayment} />
          ) : (
            <LoanFace title={draft.account} kind={draft.repayment} terms={termsText(draft)} />
          )}
        </PickedCard>
      </div>
    );
  const save = () => {
    if (!lenderLoanOk(draft, day) || taken) return setMine(true);
    setMine(false);
    onChange({ saved: true, before: null });
  };
  const cancel = () => {
    setMine(false);
    if (draft.before) return onChange({ ...draft.before, saved: true, before: null });
    onChange(emptyLenderLoan(draft.individual));
    setClosed(true);
  };
  // not saved yet: the Loans heading, + New loan under it (opening the terms again once closed), and the terms popup
  return (
    <div className="flex flex-col gap-3">
      <h3 className={cn(SECTION_TITLE, "pt-2")}>{tl("whichHeading")}</h3>
      <div className="flex flex-col items-start gap-1.5">
        <button type="button" onClick={() => setClosed(false)} className={ADD_ON_IVORY}>
          <Plus className="size-4" aria-hidden /> {tl("add")}
        </button>
        {tried && closed && <FieldMessage className="mt-0">{t("missing.loan")}</FieldMessage>}
      </div>
      {!closed && (
        <TermsPopup title={draft.before ? t("editLoanTerms") : tr("loanTermsHeading")} onClose={cancel}>
          <LenderLoanFields draft={draft} onChange={onChange} tried={tried || mine} from={day} taken={taken} takenWhy={takenWhy} />
          <TermsButtons
            onSave={save}
            wrong={mine && taken ? takenWhy : mine && !lenderLoanOk(draft, day) ? t("missing.loan") : null}
            nudge={tried && lenderLoanOk(draft, day)}
          />
        </TermsPopup>
      )}
    </div>
  );
}

// a lender debited: Which loan, its loans searched and listed (each its account, terms and what's left), + New loan
// last for one from before the app. Picked: alone with Change. New: what's left on it and when it was taken, then its
// account and terms
export function SettleLoanPart({
  lenderId,
  partyId = null,
  given = false,
  draft,
  onChange,
  tried,
  day,
}: {
  // none: a lender added with this entry, not saved yet (no loans, only + New loan)
  lenderId: string | null;
  // an individual (a party lending to us): their loans, in place of a bank's or NBFC's
  partyId?: string | null;
  // a borrower's: the loans we gave them (partyId), paid back
  given?: boolean;
  draft: SettleDraft;
  onChange: (patch: Partial<SettleDraft>) => void;
  tried: boolean;
  // the entry's day: an old loan was taken on or before it
  day: string;
}) {
  const t = useTranslations("transactions.other.loan");
  const tcm = useTranslations("common");
  const tloan = useTranslations("transactions.loan");
  const tr = useTranslations("transactions.receipt.form");
  const individual = draft.loan.individual;
  const whose = individual ? partyId : lenderId;
  // (an edit: a loan it settled as before it, never the loan the entry itself made)
  const editingId = useEditingId();
  const { loans: open, loading } = useOpenLoansOf({ kind: given ? "loanGiven" : "loanTaken", partyId: null, besides: editingId }, whose !== null);
  const loans = open?.filter((l) => l.transactionId !== editingId);
  const [search, setSearch] = useState("");
  const all =
    whose === null
      ? []
      : (loans ?? []).filter((l) =>
          individual ? l.lenderId === null && l.partyId === whose : l.lenderId === whose,
        );
  // a loan named by its account there, an individual's (none) by the ID of what made it
  const nameOfLoan = (l: (typeof all)[number]) => l.loanAccountNumber ?? l.assignedId;
  const q = search.trim().toLowerCase();
  const shown = all.filter((l) => q === "" || nameOfLoan(l).toLowerCase().includes(q));
  const picked = all.find((l) => l.id === draft.dueId);
  // a lender (bank, NBFC or individual) with no open loan, or one just added: + New loan's popup opens by itself, as a
  // credited lender's Loan terms do (once: closed, the list's + New loan opens it again)
  const [autoOpened, setAutoOpened] = useState(false);
  const noLoans = whose === null || (!loading && !!loans && all.length === 0);
  useEffect(() => {
    if (autoOpened || !noLoans || draft.adding || draft.dueId !== null) return;
    setAutoOpened(true);
    onChange({ ...emptySettle(individual), adding: true });
  }, [autoOpened, noLoans, draft.adding, draft.dueId, individual, onChange]);
  // a loan's terms in words: its EMIs, or its rate and how often
  const termsOf = (l: (typeof all)[number]) =>
    l.emiAmount !== null
      ? `${tr("repayments.emi")} ${rupees(l.emiAmount)}`
      : l.interestRate !== null
        ? `${l.interestRate}% ${l.frequency ? tloan(`frequencies.${l.frequency}`) : ""}`
        : "";
  // Change (back to the loans and + New loan) whenever the lender has a loan saved
  const change = () => onChange(emptySettle(individual));
  const termsText = useTermsText();
  const tag = useTranslations("transactions.other");
  // a picked loan's terms as the form takes them, from the loan as saved
  const draftOf = (l: (typeof all)[number]): LenderLoanDraft => ({
    ...emptyLenderLoan(individual),
    account: l.loanAccountNumber ?? "",
    repayment: l.emiAmount !== null ? "emi" : "interest",
    terms: { rate: l.interestRate === null ? "" : String(l.interestRate), frequency: l.frequency },
    dueOn: l.dueOn ?? "",
    emi: l.emiAmount === null ? "" : String(l.emiAmount),
    emiCount: l.emiCount === null ? "" : String(l.emiCount),
  });
  const takenDay = picked
    ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(picked.dated))
    : day;
  // Save under a picked loan's terms: kept (they're rewritten with the entry); Cancel gives back how they were
  // (a bank's or NBFC's: never another of its loans' account number)
  const pickedTaken = !individual && accountUsed(loans, lenderId, draft.loan.account, draft.dueId);
  const oldTaken = !individual && accountUsed(loans, lenderId, draft.loan.account);
  const savePicked = () => {
    if (!lenderLoanOk(draft.loan, takenDay) || pickedTaken) return setMine(true);
    setMine(false);
    onChange({ termsOpen: false, termsEdited: true, before: null });
  };
  const cancelPicked = () => {
    setMine(false);
    onChange(
      draft.before ? { ...draft.before, termsOpen: false, before: null } : { termsOpen: false },
    );
  };
  // an old loan added: Save tapped with something wrong shows it in red; Save folds it into its card, Cancel gives back
  // what was saved (first time: back to the loans, or for a new lender empty again). Only the form keeps it
  const [mine, setMine] = useState(false);
  const red = tried || mine;
  const saveOld = () => {
    if (!oldLoanOk(draft, day) || oldTaken) return setMine(true);
    setMine(false);
    onChange({ saved: true, before: null });
  };
  const cancelOld = () => {
    setMine(false);
    if (draft.before) return onChange({ ...draft.before, saved: true, before: null });
    // (back to the loans, + New loan last: a new lender's list is empty)
    onChange(emptySettle(individual));
  };

  return (
    <div className="flex flex-col gap-3">
      <h3 className={cn(SECTION_TITLE, "pt-2")}>{t("whichHeading")}</h3>

      {/* one picked: its account and terms, what's left on the right, then Change */}
      {/* (Edit terms beside Change: its terms open under it, kept in the form and changed only with the entry; once
          changed, the new ones show) */}
      {picked && (
        <PickedCard
          aside={<span className="shrink-0 tabular font-semibold">{rupees(picked.left)}</span>}
          more={
            draft.termsOpen
              ? undefined
              : {
                  label: tloan("editTerms"),
                  onClick: () =>
                    onChange({
                      termsOpen: true,
                      before: draft,
                      loan: draft.termsEdited ? draft.loan : draftOf(picked),
                    }),
                }
          }
          onChange={change}
        >
          <LoanFace
            title={draft.termsEdited && !individual ? draft.loan.account : nameOfLoan(picked)}
            kind={draft.termsEdited ? draft.loan.repayment : picked.emiAmount !== null ? "emi" : "interest"}
            terms={draft.termsEdited ? termsText(draft.loan) : termsOf(picked)}
          />
        </PickedCard>
      )}
      {picked && draft.termsOpen && (
        <TermsPopup title={tag("editLoanTerms")} onClose={cancelPicked}>
          <LenderLoanFields
            draft={draft.loan}
            onChange={(patch) => onChange({ loan: { ...draft.loan, ...patch } })}
            tried={red}
            from={takenDay}
            taken={pickedTaken}
          />
          <TermsButtons
            onSave={savePicked}
            wrong={mine && pickedTaken ? t("accountTaken") : mine && !lenderLoanOk(draft.loan, takenDay) ? tag("missing.loan") : null}
            nudge={tried && lenderLoanOk(draft.loan, takenDay)}
          />
        </TermsPopup>
      )}

      {/* one from before the app: "New loan" with Change (none for a new lender: it has no others to pick), then what's
          left and when it was taken, its account and terms */}
      {/* one added and saved: as a picked loan, its account and terms, what's left on the right, then Edit terms
          (opens it again, kept to give back) beside Change (back to the loans; a new lender's has none) */}
      {draft.adding && draft.saved && (
        <PickedCard
          aside={
            <span className="shrink-0 tabular font-semibold">{rupees(Number(draft.amount))}</span>
          }
          more={{
            label: tloan("editTerms"),
            onClick: () => onChange({ saved: false, before: draft }),
          }}
          onChange={all.length > 0 ? change : undefined}
        >
          {/* (an individual's has no account: its terms alone) */}
          <LoanFace
            title={individual ? termsText(draft.loan) : draft.loan.account}
            kind={draft.loan.repayment}
            terms={individual ? undefined : termsText(draft.loan)}
          />
        </PickedCard>
      )}

      {draft.adding && !draft.saved && (
        <>
          {whose !== null && !draft.before && (
            <PickedCard oneLine onChange={change}>
              <span className="min-w-0 flex-1 truncate font-semibold">{t("add")}</span>
            </PickedCard>
          )}
          <TermsPopup title={draft.before ? tag("editLoanTerms") : t("add")} onClose={cancelOld}>
            <OldLoanFields draft={draft} onChange={onChange} red={red} day={day} taken={oldTaken} />
            <TermsButtons
              onSave={saveOld}
              wrong={mine && oldTaken ? t("accountTaken") : mine && !oldLoanOk(draft, day) ? t("missingOld") : null}
              nudge={tried && oldLoanOk(draft, day)}
            />
          </TermsPopup>
        </>
      )}

      {/* choosing: the search, the loans two to a line, + New loan last */}
      {!picked && !draft.adding && (
        <>
          <label className={cn(PICK_SEARCH, fieldClass(tried))}>
            <Search className="size-4 shrink-0" aria-hidden />
            <input
              type="search"
              value={search}
              maxLength={ACCOUNT_MAX}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("search")}
              aria-label={t("search")}
              aria-invalid={tried || undefined}
              className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-chestnut/60"
            />
            {search && (
              <ClearButton
                onClear={() => setSearch("")}
                label={tcm("clearSearch")}
                surface="ivory"
              />
            )}
            <MicButton onText={setSearch} />
          </label>
          <div className={cn(PICK_LIST, PICK_TWO_COLUMNS)}>
            {shown.map((l) => (
              <button
                key={l.id}
                type="button"
                onClick={() => onChange({ dueId: l.id, left: l.left, adding: false, loan: draftOf(l), taken: indiaDay(l.dated) })}
                className={PICK_ROW}
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-semibold">{nameOfLoan(l)}</span>
                  <span className="text-xs opacity-70">{termsOf(l)}</span>
                </span>
                <span className="shrink-0 tabular text-sm font-semibold">{rupees(l.left)}</span>
              </button>
            ))}
            {shown.length === 0 && (whose === null || !loading) && (
              <p className="col-span-full px-1 py-2 text-sm">{t("none")}</p>
            )}
            <div className={PICK_NEW}>
              <button
                type="button"
                onClick={() => onChange({ ...emptySettle(individual), adding: true })}
                className={ADD_ON_IVORY}
              >
                <Plus className="size-4" aria-hidden /> {t("add")}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// an old loan from before the app: what's left and when it was taken (on or before the entry's day), then its account
// and terms. In the Old loan popup and a new lender's Loan terms
export function OldLoanFields({
  draft,
  onChange,
  red,
  day,
  taken = false,
}: {
  taken?: boolean;
  draft: SettleDraft;
  onChange: (patch: Partial<SettleDraft>) => void;
  red: boolean;
  day: string;
}) {
  const t = useTranslations("transactions.other.loan");
  const tc = useTranslations("transactions.chat");
  // the account first, then what's left and when it was taken, then Loan type and its terms: each on a whole row
  return (
    <LenderLoanFields
      draft={draft.loan}
      onChange={(patch) => onChange({ loan: { ...draft.loan, ...patch } })}
      tried={red}
      from={draft.dated}
      taken={taken}
      afterAccount={
        <>
          <label className={fieldRow}>
            <span>
              {t("amountLeft")}
              <RequiredMark />
            </span>
            <RupeeBox
              value={draft.amount}
              onChange={(amount) => onChange({ amount })}
              bad={red && !(Number(draft.amount) > 0)}
            />
          </label>
          <label className={fieldRow}>
            <span>
              {tc("oldLoanTaken")}
              <RequiredMark />
            </span>
            <DateInput
              value={draft.dated}
              max={day}
              onChange={(dated) =>
                onChange({ dated: dated !== "" && dated > day ? draft.dated : dated })
              }
              calendar
              calendarBeside
              calendarInFlow
              calendarLabel={tc("oldLoanTaken")}
              aria-invalid={(red && draft.dated === "") || undefined}
              className={input(red && draft.dated === "")}
            />
          </label>
        </>
      }
    />
  );
}
