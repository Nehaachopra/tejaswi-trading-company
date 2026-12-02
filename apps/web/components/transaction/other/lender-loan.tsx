"use client";

import { IndianRupee, Plus, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { ClearButton } from "~/components/ui/clear-button";
import { DateInput } from "~/components/ui/date-input";
import { MicButton } from "~/components/ui/mic-button";
import { NumberInput } from "~/components/ui/number-input";
import { RequiredMark } from "~/components/ui/required-mark";
import { fieldClass } from "~/components/ui/card-form";
import { ADD_ON_IVORY, PICK_LIST, PICK_NEW, PICK_ROW, PICK_SEARCH, PICK_TWO_COLUMNS } from "~/components/ui/page-styles";
import { rupees } from "~/lib/format";
import { wordsToNumber } from "~/lib/number-words";
import { cn } from "~/lib/utils";
import { useOpenLoansOf } from "~/providers/dues";

import { SECTION_TITLE } from "../../account/party/party-fields";
import { emptyLoan, type LoanDraft, loanInput, loanProblems, LoanTerms } from "../loans/loan-terms";
import { fieldRow, input, pickRow } from "../shared/form-basics";
import { PickedCard } from "../shared/picked-card";
import { PlacePicker } from "../shared/place-picker";

const ACCOUNT_MAX = 30;
const ACCOUNT_RE = /^[A-Z0-9/-]+$/;

// a lender's loan as Others asks it: its account there, then interest (rate, how often, due back by) or EMIs
export type LenderLoanDraft = {
  account: string;
  // none until picked: no terms show before it
  repayment: "interest" | "emi" | null;
  terms: LoanDraft;
  dueOn: string;
  emi: string;
  emiCount: string;
};

export const emptyLenderLoan = (): LenderLoanDraft => ({
  account: "",
  repayment: null,
  // a bank's interest is usually monthly; it can still be changed
  terms: { ...emptyLoan(), frequency: "monthly" },
  dueOn: "",
  emi: "",
  emiCount: "",
});

// what's wrong with it, field by field (`from`: the day it was taken, never due back before it)
export const lenderLoanProblems = (d: LenderLoanDraft, from: string) => {
  const terms = loanProblems(d.terms);
  return {
    account: !ACCOUNT_RE.test(d.account),
    repayment: d.repayment === null,
    rate: d.repayment === "interest" && terms.rate,
    frequency: d.repayment === "interest" && terms.frequency,
    dueOn: d.repayment === "interest" && d.dueOn !== "" && from !== "" && d.dueOn < from,
    emi: d.repayment === "emi" && !(Number(d.emi) > 0),
    emiCount: d.repayment === "emi" && !(Number(d.emiCount) > 0),
  };
};
export const lenderLoanOk = (d: LenderLoanDraft, from: string) => !Object.values(lenderLoanProblems(d, from)).some(Boolean);

// as the API takes it
export const lenderLoanInput = (d: LenderLoanDraft) =>
  d.repayment === "emi"
    ? { loanAccountNumber: d.account, interestRate: null, frequency: null, dueOn: null, emiAmount: Number(d.emi), emiCount: Number(d.emiCount) }
    : { loanAccountNumber: d.account, ...loanInput(d.terms), dueOn: d.dueOn || null, emiAmount: null, emiCount: null };

// a lender debited: the loan it settles, one still open or one from before the app added here
export type SettleDraft = { dueId: string | null; left: number; adding: boolean; amount: string; dated: string; loan: LenderLoanDraft };

export const emptySettle = (): SettleDraft => ({ dueId: null, left: 0, adding: false, amount: "", dated: "", loan: emptyLenderLoan() });

export const settleOk = (d: SettleDraft, day: string) =>
  d.dueId !== null || (d.adding && Number(d.amount) > 0 && d.dated !== "" && d.dated <= day && lenderLoanOk(d.loan, d.dated));

// the most it can settle: what's left on the loan picked, or on the old one being added
export const settleCap = (d: SettleDraft) => (d.dueId !== null ? d.left : d.adding ? Number(d.amount) || 0 : 0);

// a box with ₹ at its left and the mic beside it, taking a number said
function RupeeBox({ value, onChange, bad, id }: { value: string; onChange: (v: string) => void; bad: boolean; id?: string }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="relative block min-w-0 flex-1">
        <IndianRupee className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2" aria-hidden />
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
}: {
  draft: LenderLoanDraft;
  onChange: (patch: Partial<LenderLoanDraft>) => void;
  tried: boolean;
  // the day it was taken: Due back by never before it
  from: string;
}) {
  const tl = useTranslations("transactions.lender");
  const tr = useTranslations("transactions.receipt.form");
  const tc = useTranslations("transactions.chat");
  const bad = lenderLoanProblems(draft, from);
  const show = (k: keyof typeof bad) => tried && bad[k];
  return (
    <div className="flex flex-col gap-3">
      {/* the account number (capitals, digits, / and - only), Loan type beside it */}
      <div className="grid items-start gap-x-6 gap-y-3 sm:grid-cols-2">
        <label className={fieldRow}>
          <span>
            {tl("account")}
            <RequiredMark />
          </span>
          <input
            value={draft.account}
            maxLength={ACCOUNT_MAX}
            autoCapitalize="characters"
            onChange={(e) => onChange({ account: e.target.value.toUpperCase().replace(/[^A-Z0-9/-]/g, "") })}
            aria-invalid={show("account") || undefined}
            className={cn(input(show("account")), "tabular uppercase")}
          />
        </label>
        {/* how it's paid back, beside it: an accordion, nothing picked to start with */}
        <div className={pickRow}>
          <span>
            {tr("loanType")}
            <RequiredMark />
          </span>
          <PlacePicker
            label={tr("loanType")}
            places={(["interest", "emi"] as const).map((r) => ({ id: r, name: tr(`repayments.${r}`), disabled: false }))}
            value={draft.repayment}
            onPick={(repayment) => onChange({ repayment })}
            invalid={show("repayment")}
          />
        </div>
      </div>

      {/* its terms, once the loan type is picked */}
      {draft.repayment === "emi" ? (
        // EMIs: the EMI and how many
        <div className="grid items-start gap-x-6 gap-y-3 sm:grid-cols-2">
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
                  if (n !== null && Number.isInteger(n) && n > 0 && n <= 600) onChange({ emiCount: String(n) });
                }}
              />
            </span>
          </label>
        </div>
      ) : draft.repayment === "interest" ? (
        <>
          <LoanTerms draft={draft.terms} onChange={(patch) => onChange({ terms: { ...draft.terms, ...patch } })} tried={tried} />
          {/* Due back by, on the app's calendar (its × takes it off) */}
          <div className="grid gap-x-6 sm:grid-cols-2">
            <label className={fieldRow}>
              <span>{tc("q.dueOn")}</span>
              <DateInput
                value={draft.dueOn}
                min={from || undefined}
                onChange={(dueOn) => onChange({ dueOn })}
                calendar
                calendarBeside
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

// a lender credited: the new loan under its own heading
export function NewLoanPart({ draft, onChange, tried, day }: { draft: LenderLoanDraft; onChange: (patch: Partial<LenderLoanDraft>) => void; tried: boolean; day: string }) {
  const t = useTranslations("transactions.other.loan");
  return (
    <div className="flex flex-col gap-3">
      <h3 className={cn(SECTION_TITLE, "pt-2")}>{t("newHeading")}</h3>
      <LenderLoanFields draft={draft} onChange={onChange} tried={tried} from={day} />
    </div>
  );
}

// a lender debited: Which loan, its loans searched and listed (each its account, terms and what's left), + New loan
// last for one from before the app. Picked: alone with Change. New: what's left on it and when it was taken, then its
// account and terms
export function SettleLoanPart({
  lenderId,
  draft,
  onChange,
  tried,
  day,
}: {
  // none: a lender added with this entry, not saved yet (no loans, only + New loan)
  lenderId: string | null;
  draft: SettleDraft;
  onChange: (patch: Partial<SettleDraft>) => void;
  tried: boolean;
  // the entry's day: an old loan was taken on or before it
  day: string;
}) {
  const t = useTranslations("transactions.other.loan");
  const tc = useTranslations("transactions.chat");
  const tcm = useTranslations("common");
  const tloan = useTranslations("transactions.loan");
  const tr = useTranslations("transactions.receipt.form");
  const { loans, loading } = useOpenLoansOf({ kind: "loanTaken", partyId: null }, lenderId !== null);
  const [search, setSearch] = useState("");
  const all = lenderId === null ? [] : (loans ?? []).filter((l) => l.lenderId === lenderId);
  const q = search.trim().toLowerCase();
  const shown = all.filter((l) => q === "" || (l.loanAccountNumber ?? "").toLowerCase().includes(q));
  const picked = all.find((l) => l.id === draft.dueId);
  // a loan's terms in words: its EMIs, or its rate and how often
  const termsOf = (l: (typeof all)[number]) =>
    l.emiAmount !== null ? `${tr("repayments.emi")} ${rupees(l.emiAmount)}` : l.interestRate !== null ? `${l.interestRate}% ${l.frequency ? tloan(`frequencies.${l.frequency}`) : ""}` : "";
  const change = () => onChange(emptySettle());

  return (
    <div className="flex flex-col gap-3">
      {/* (a new lender: its loan straight away, under Loan terms) */}
      <h3 className={cn(SECTION_TITLE, "pt-2")}>{lenderId === null ? tr("loanTermsHeading") : t("whichHeading")}</h3>

      {/* one picked: its account and terms, what's left on the right, then Change */}
      {picked && (
        <PickedCard aside={<span className="shrink-0 tabular font-semibold">{rupees(picked.left)}</span>} onChange={change}>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="min-w-0 truncate font-heading text-base font-bold">{picked.loanAccountNumber}</span>
            <span className="text-xs">{termsOf(picked)}</span>
          </span>
        </PickedCard>
      )}

      {/* one from before the app: "New loan" with Change (none for a new lender: it has no others to pick), then what's
          left and when it was taken, its account and terms */}
      {draft.adding && (
        <>
          {lenderId !== null && (
            <PickedCard oneLine onChange={change}>
              <span className="min-w-0 flex-1 truncate font-semibold">{t("add")}</span>
            </PickedCard>
          )}
          <div className="grid items-start gap-x-6 gap-y-3 sm:grid-cols-2">
            <label className={fieldRow}>
              <span>
                {t("amountLeft")}
                <RequiredMark />
              </span>
              <RupeeBox value={draft.amount} onChange={(amount) => onChange({ amount })} bad={tried && !(Number(draft.amount) > 0)} />
            </label>
            <label className={fieldRow}>
              <span>
                {tc("oldLoanTaken")}
                <RequiredMark />
              </span>
              <DateInput
                value={draft.dated}
                max={day}
                onChange={(dated) => onChange({ dated: dated !== "" && dated > day ? draft.dated : dated })}
                calendar
                calendarBeside
                calendarLabel={tc("oldLoanTaken")}
                aria-invalid={(tried && draft.dated === "") || undefined}
                className={input(tried && draft.dated === "")}
              />
            </label>
          </div>
          <LenderLoanFields draft={draft.loan} onChange={(patch) => onChange({ loan: { ...draft.loan, ...patch } })} tried={tried} from={draft.dated} />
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
            {search && <ClearButton onClear={() => setSearch("")} label={tcm("clearSearch")} surface="ivory" />}
            <MicButton onText={setSearch} />
          </label>
          <div className={cn(PICK_LIST, PICK_TWO_COLUMNS)}>
            {shown.map((l) => (
              <button key={l.id} type="button" onClick={() => onChange({ dueId: l.id, left: l.left, adding: false })} className={PICK_ROW}>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-semibold">{l.loanAccountNumber}</span>
                  <span className="text-xs opacity-70">{termsOf(l)}</span>
                </span>
                <span className="shrink-0 tabular text-sm font-semibold">{rupees(l.left)}</span>
              </button>
            ))}
            {shown.length === 0 && (lenderId === null || !loading) && <p className="col-span-full px-1 py-2 text-sm">{t("none")}</p>}
            <div className={PICK_NEW}>
              <button type="button" onClick={() => onChange({ ...emptySettle(), adding: true })} className={ADD_ON_IVORY}>
                <Plus className="size-4" aria-hidden /> {t("add")}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
