"use client";

import { IndianRupee } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { MicButton } from "~/components/ui/mic-button";
import { wordsToNumber } from "~/lib/number-words";
import { fieldClass } from "~/components/ui/card-form";
import { DateInput } from "~/components/ui/date-input";
import { FieldMessage } from "~/components/ui/field-message";
import { NumberInput } from "~/components/ui/number-input";
import { RequiredMark } from "~/components/ui/required-mark";
import { useAddOldDue } from "~/providers/dues";
import { cn } from "~/lib/utils";

import { indiaDay } from "../../account/balance";
import {
  draftInput as partyInput,
  draftOk as partyOk,
  emptyDraft as emptyParty,
  type PartyDraft,
  SECTION_TITLE,
} from "../../account/party/party-fields";
import { type LedgerChoice, LedgerSearch, type Pickable } from "../pickers/ledger-picker";
import { chip } from "../receipt/shared";
import { PartyEditor } from "../shared/party-editor";
import { NewPartySave } from "./new-party-save";
import {
  type BankLender,
  emptyLender,
  lenderInput,
  type LenderDraft,
  LenderFields,
  lenderOk,
} from "./lender-fields";
import { emptyLoan, type LoanDraft, loanInput, loanProblems, LoanTerms } from "./loan-terms";
import { usePhoneMatches } from "../pickers/party-finder";
import { PartySearchView } from "../shared/customer-stage";
import { fieldRow } from "../shared/form-basics";
import { PickedCard } from "../shared/picked-card";

const LENDERS = ["bank", "nbfc", "individual"] as const;
type Lender = (typeof LENDERS)[number];

const input = (bad: boolean) =>
  `min-h-11 w-full min-w-0 px-3 text-base placeholder:text-chestnut/60 ${fieldClass(bad)}`;

// a loan from before the app, added in the payment or receipt that settles it, over two stages. One we took: on Paid
// to, the kind of lender, then who (a party for an individual, a lender with its loan account for a bank or NBFC); one
// we gave (`given`) is always to a party. Then on Loan terms: how much, when, and its terms; that stage's Next adds it.
// The form's state lives with the payment or receipt, so it stays while the stages change
export function useOldLoan(given: boolean) {
  const { add, refreshAfterOld } = useAddOldDue();
  const [who, setWho] = useState<LedgerChoice>(null);
  const [newParty, setNewParty] = useState<PartyDraft>(() => emptyParty());
  const [amount, setAmount] = useState("");
  const [dated, setDated] = useState(() => indiaDay(new Date()));
  // a loan we gave is always to a person
  const [lender, setLender] = useState<Lender | null>(given ? "individual" : null);
  const [bankLender, setBankLender] = useState<LenderDraft>(emptyLender);
  const [terms, setTerms] = useState<LoanDraft>(emptyLoan);
  const [dueOn, setDueOn] = useState("");
  // a bank's or NBFC's loan we took: paid back with interest and repayments, or a number of EMIs (its EMI amount kept
  // with the lender, as the lender's loan has it)
  const [repayment, setRepayment] = useState<"interest" | "emi">("interest");
  const [emiCount, setEmiCount] = useState("");
  const [failed, setFailed] = useState<string | null>(null);

  const phoneMatches = usePhoneMatches(newParty.phone, "customer");
  const matched = who?.kind === "party" && phoneMatches.length > 0 ? phoneMatches[0]! : null;
  const bank: BankLender | null = lender === "bank" || lender === "nbfc" ? lender : null;
  const emiLoan = !given && bank !== null && repayment === "emi";
  // Paid to's part: the lender, and who
  const whoDone =
    lender !== null &&
    (bank
      ? lenderOk(bankLender)
      : who !== null && (who.kind !== "party" || (!matched && partyOk(newParty, true))));
  // Loan terms' part: how much, when, the rate and how often, a due date not before it was given
  const value = Number(amount.replace(/,/g, ""));
  const dueBad = dueOn !== "" && dueOn < dated;
  const termsDone =
    value > 0 &&
    dated !== "" &&
    (emiLoan
      ? Number(bankLender.emi) > 0 && Number(emiCount) > 0
      : !Object.values(loanProblems(terms)).some(Boolean) && !dueBad);

  // what comes under the source (who, a lender, the amount and terms): cleared when the source changes
  const resetBelow = () => {
    setWho(null);
    setNewParty(emptyParty());
    setBankLender(emptyLender());
    setAmount("");
    setDated(indiaDay(new Date()));
    setTerms(emptyLoan());
    setDueOn("");
    setRepayment("interest");
    setEmiCount("");
    setFailed(null);
  };
  // a fresh form, each time + Old loan is tapped
  const reset = () => {
    setWho(null);
    setNewParty(emptyParty());
    setAmount("");
    setDated(indiaDay(new Date()));
    setLender(given ? "individual" : null);
    setBankLender(emptyLender());
    setTerms(emptyLoan());
    setDueOn("");
    setRepayment("interest");
    setEmiCount("");
    setFailed(null);
  };

  // adds it: the new loan's id, or null when it couldn't be added (the reason shows on Loan terms)
  const save = async (): Promise<string | null> => {
    setFailed(null);
    if (!whoDone || !termsDone || add.isPending) return null;
    try {
      const due = await add.mutateAsync({
        kind: given ? "loanGiven" : "loanTaken",
        partyLedgerId: !bank && who?.kind === "ledger" ? who.ledger.id : null,
        newParty: !bank && who?.kind === "party" ? partyInput(newParty) : null,
        // (its EMI only on an EMI loan)
        lender: bank ? { ...lenderInput(bankLender, bank), emiAmount: emiLoan ? Number(bankLender.emi) : null } : null,
        amount: value,
        dated,
        // an EMI loan: its EMIs, no rate or due date
        ...(emiLoan
          ? { dueOn: null, interestRate: null, frequency: null, emiCount: Number(emiCount) }
          : { dueOn: dueOn || null, ...loanInput(terms), emiCount: null }),
        lenderType: given ? null : lender,
        remarks: "",
      });
      await refreshAfterOld();
      return due.id;
    } catch (e) {
      setFailed((e as Error).message);
      return null;
    }
  };

  return {
    given,
    who,
    setWho,
    newParty,
    setNewParty,
    matched,
    amount,
    setAmount,
    value,
    dated,
    setDated,
    lender,
    setLender,
    bank,
    bankLender,
    setBankLender,
    terms,
    setTerms,
    dueOn,
    setDueOn,
    dueBad,
    repayment,
    setRepayment,
    emiCount,
    setEmiCount,
    emiLoan,
    whoDone,
    termsDone,
    failed,
    saving: add.isPending,
    reset,
    resetBelow,
    save,
  };
}
export type OldLoan = ReturnType<typeof useOldLoan>;

// Paid to's part: "Old loan" with Change (back to the open loans) on top, the source (an accordion), then who
export function OldLoanWho({
  loan,
  tried,
  newPartyDetails,
  onChange,
  markTried,
}: {
  loan: OldLoan;
  tried: boolean;
  // the form's own way of taking someone new, so it works the same here
  newPartyDetails: (
    draft: PartyDraft,
    setDraft: React.Dispatch<React.SetStateAction<PartyDraft>>,
    match: Pickable | null,
    pickMatch: (m: Pickable) => void,
  ) => React.ReactNode;
  // Change on "Old loan": back to the open loans
  onChange: () => void;
  // the form's red marks turned on (a new individual's Save)
  markTried: () => void;
}) {
  const t = useTranslations("transactions.chat");
  const tl = useTranslations("transactions.loan");
  const {
    given,
    lender,
    setLender,
    resetBelow,
    setTerms,
    bank,
    bankLender,
    setBankLender,
    who,
    setWho,
    setNewParty,
    newParty,
    matched,
  } = loan;
  // the picked individual's details being changed right here
  const [editingWho, setEditingWho] = useState(false);
  return (
    <div className="flex flex-col gap-4">
      {/* as a new party: "Old loan" on top, Change goes back to the open loans */}
      <PickedCard oneLine onChange={onChange}>
        <span className="min-w-0 flex-1 truncate font-semibold">{t("oldLoan")}</span>
      </PickedCard>
      {/* first, for a loan we took, the kind of lender as buttons (as a loan received's Received from): it decides the
          TDS, and the rest of the form follows it */}
      {!given && (
        <div role="radiogroup" aria-label={tl("lender")} className="flex flex-wrap gap-2">
          {LENDERS.map((l) => (
            <button
              key={l}
              type="button"
              role="radio"
              aria-checked={lender === l}
              onClick={() => {
                if (l === lender) return;
                // another lender: everything under it starts again (no leftovers from the one before)
                resetBelow();
                setEditingWho(false);
                setLender(l);
                // a bank's interest is usually monthly; it can still be changed
                if (l !== "individual") setTerms((d) => ({ ...d, frequency: d.frequency ?? "monthly" }));
              }}
              className={chip(lender === l)}
            >
              {tl(`lenders.${l}`)}
            </button>
          ))}
        </div>
      )}
      {tried && lender === null && (
        <FieldMessage className="mt-0">{t("oldLoanLender")}</FieldMessage>
      )}

      {/* a loan we gave: who it was given to as a heading over its search */}
      {given && <h3 className={SECTION_TITLE}>{t("oldLoanTo")}</h3>}

      {/* a bank or NBFC: as a loan received's (its LENDER heading, a new one saved with Save, then its loan account) */}
      {bank && (
        <LenderFields
          key={bank}
          type={bank}
          draft={bankLender}
          onChange={(patch) => setBankLender((d) => ({ ...d, ...patch }))}
          tried={tried}
          stepwise
        />
      )}

      {/* an individual we took it from: as a loan received's, the search (Edit on the one picked), someone new with
          Cancel and Save */}
      {!given && lender === "individual" && (
        <>
          <LedgerSearch
            purpose="receipt"
            receiptKind="loanTaken"
            value={who}
            onChange={(c) => {
              setWho(c);
              setEditingWho(false);
              if (c?.kind === "party") setNewParty(emptyParty());
            }}
            canAdd
            addParty
            onEdit={who?.kind === "ledger" && who.ledger.party ? () => setEditingWho((on) => !on) : undefined}
            placeholder={t("hints.from")}
          />
          {editingWho && who?.kind === "ledger" && who.ledger.party && (
            <PartyEditor
              rows
              ledger={who.ledger}
              setLedger={(ledger) => setWho({ kind: "ledger", ledger })}
              close={() => setEditingWho(false)}
            />
          )}
          {who?.kind === "party" && (
            <>
              {newPartyDetails(newParty, setNewParty, matched, (m) => setWho({ kind: "ledger", ledger: m }))}
              <NewPartySave
                draft={newParty}
                setDraft={setNewParty}
                matched={matched}
                markTried={markTried}
                onSaved={(ledger) => setWho({ kind: "ledger", ledger })}
                onCancel={() => setWho(null)}
              />
            </>
          )}
        </>
      )}

      {/* a loan we gave: an existing party or someone new */}
      {given && (
        // as a new supplier's Paid to: the search, then "New party" with Change over their details
        <PartySearchView
          search={{
            purpose: "receipt",
            receiptKind: "customer",
            value: who,
            onChange: (c) => {
              setWho(c);
              if (c?.kind === "party") setNewParty(emptyParty());
            },
            canAdd: true,
            placeholder: t("hints.from"),
          }}
          newPartyCard={who?.kind === "party"}
          form={
            who?.kind === "party" &&
            newPartyDetails(newParty, setNewParty, matched, (m) =>
              setWho({ kind: "ledger", ledger: m }),
            )
          }
        />
      )}

    </div>
  );
}

// Loan terms' part: how much and when, the rate and how often, the due date (a bank's last EMI); its Next adds it
export function OldLoanTerms({ loan, tried }: { loan: OldLoan; tried: boolean }) {
  // a loan we took: as a loan received's terms
  if (!loan.given) return <TakenTerms loan={loan} tried={tried} />;
  return <GivenTerms loan={loan} tried={tried} />;
}

// a heading inside the card, as the card's own
const HEADING = "text-xs font-semibold uppercase tracking-[0.08em] opacity-60";

// an old loan we took, as a loan received's Loan terms: a bank's or NBFC's first says how it's paid back (Loan type:
// interest and repayments, or EMIs) over a Loan terms heading; then how much is left and when it was taken, then its
// interest (the rate, how often, Due back by) or its EMIs (the EMI, how many). Every box has its button beside it (a
// mic, or the app's calendar); its Next adds it
function TakenTerms({ loan, tried }: { loan: OldLoan; tried: boolean }) {
  const t = useTranslations("transactions.chat");
  const tr = useTranslations("transactions.receipt.form");
  const {
    bank,
    amount,
    setAmount,
    value,
    dated,
    setDated,
    terms,
    setTerms,
    dueOn,
    setDueOn,
    dueBad,
    repayment,
    setRepayment,
    emiCount,
    setEmiCount,
    bankLender,
    setBankLender,
    failed,
  } = loan;
  const noEmi = tried && !(Number(bankLender.emi) > 0);
  const noCount = tried && !(Number(emiCount) > 0);
  // a box and the mic beside it, taking a number said
  const withMic = (box: React.ReactNode, set: (n: number) => void) => (
    <span className="flex min-w-0 items-center gap-2">
      <span className="relative block min-w-0 flex-1">{box}</span>
      <MicButton
        throughPauses
        onText={(said) => {
          const n = wordsToNumber(said);
          if (n !== null && n > 0) set(n);
        }}
      />
    </span>
  );
  const rupee = <IndianRupee className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2" aria-hidden />;
  return (
    <div className="flex flex-col gap-4">
      {/* a bank's or NBFC's: how it's paid back, under its Loan type heading, then the Loan terms heading */}
      {bank && (
        <>
          <h3 className={HEADING}>{tr("loanType")}</h3>
          <div role="radiogroup" aria-label={tr("loanType")} className="flex flex-wrap gap-2">
            {(["interest", "emi"] as const).map((r) => (
              <button
                key={r}
                type="button"
                role="radio"
                aria-checked={repayment === r}
                onClick={() => setRepayment(r)}
                className={chip(repayment === r)}
              >
                {tr(`repayments.${r}`)}
              </button>
            ))}
          </div>
          <h3 className={HEADING}>{tr("loanTermsHeading")}</h3>
        </>
      )}

      {/* how much is left on it, and when it was taken */}
      <div className="grid items-start gap-x-6 gap-y-3 sm:grid-cols-2">
        <label className={fieldRow}>
          <span>
            {t("q.amount")}
            <RequiredMark />
          </span>
          {withMic(
            <>
              {rupee}
              <NumberInput
                value={amount}
                onChange={setAmount}
                decimals={2}
                maxDigits={13}
                placeholder="0"
                aria-invalid={(tried && value === 0) || undefined}
                className={cn(input(tried && value === 0), "tabular pl-9 text-right")}
              />
            </>,
            (n) => setAmount(String(n)),
          )}
        </label>
        <label className={fieldRow}>
          <span>
            {t("oldLoanTaken")}
            <RequiredMark />
          </span>
          <DateInput
            value={dated}
            max={indiaDay(new Date())}
            onChange={setDated}
            calendar
            calendarBeside
            calendarLabel={t("oldLoanTaken")}
            aria-invalid={(tried && dated === "") || undefined}
            className={input(tried && dated === "")}
          />
        </label>
      </div>

      {bank && repayment === "emi" ? (
        // EMIs: the EMI and how many
        <div className="grid items-start gap-x-6 gap-y-3 sm:grid-cols-2">
          <label className={fieldRow}>
            <span>
              {tr("emiAmount")}
              <RequiredMark />
            </span>
            {withMic(
              <>
                {rupee}
                <NumberInput
                  value={bankLender.emi}
                  onChange={(emi) => setBankLender((d) => ({ ...d, emi }))}
                  decimals={2}
                  maxDigits={13}
                  placeholder="0"
                  aria-invalid={noEmi || undefined}
                  className={cn(input(noEmi), "tabular pl-9 text-right")}
                />
              </>,
              (n) => setBankLender((d) => ({ ...d, emi: String(n) })),
            )}
          </label>
          <label className={fieldRow}>
            <span>
              {tr("emiCount")}
              <RequiredMark />
            </span>
            {withMic(
              <NumberInput
                value={emiCount}
                onChange={setEmiCount}
                maxDigits={3}
                max={600}
                placeholder="0"
                aria-invalid={noCount || undefined}
                className={cn(input(noCount), "tabular text-right")}
              />,
              (n) => Number.isInteger(n) && n <= 600 && setEmiCount(String(n)),
            )}
          </label>
        </div>
      ) : (
        <>
          <LoanTerms draft={terms} onChange={(patch) => setTerms((d) => ({ ...d, ...patch }))} tried={tried} />
          {/* Due back by on the left, the day on the app's calendar on the right (its × takes it off) */}
          <div className="grid gap-x-6 sm:grid-cols-2">
            <label className={fieldRow}>
              <span>{t("q.dueOn")}</span>
              <DateInput
                value={dueOn}
                min={dated}
                onChange={setDueOn}
                calendar
                calendarBeside
                clearLabel={tr("clearDueOn")}
                calendarLabel={t("q.dueOn")}
                aria-invalid={dueBad || undefined}
                className={input(dueBad)}
              />
            </label>
          </div>
        </>
      )}
      {failed && <FieldMessage className="mt-0">{failed}</FieldMessage>}
    </div>
  );
}

// an old loan we gave: how much and when, its interest, and when it's due back
function GivenTerms({ loan, tried }: { loan: OldLoan; tried: boolean }) {
  const t = useTranslations("transactions.chat");
  const {
    given,
    bank,
    amount,
    setAmount,
    value,
    dated,
    setDated,
    terms,
    setTerms,
    dueOn,
    setDueOn,
    dueBad,
    failed,
  } = loan;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        <label className={fieldRow}>
          <span>
            {t("q.amount")}
            <RequiredMark />
          </span>
          <span className={cn("relative block", value > 0 && "text-ivory")}>
            <IndianRupee
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2"
              aria-hidden
            />
            <NumberInput
              value={amount}
              onChange={setAmount}
              decimals={2}
              maxDigits={13}
              placeholder="0"
              aria-invalid={(tried && value === 0) || undefined}
              className={cn(
                input(tried && value === 0),
                "pl-9 font-semibold",
                value > 0 && "bg-chestnut text-ivory caret-ivory",
              )}
            />
          </span>
        </label>
      </div>

      <LoanTerms
        draft={terms}
        onChange={(patch) => setTerms((d) => ({ ...d, ...patch }))}
        tried={tried}
      />

      {/* when it was taken (or given), and when it's due back, side by side */}
      <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        <label className={fieldRow}>
          <span>
            {t(given ? "oldLoanGiven" : "oldLoanTaken")}
            <RequiredMark />
          </span>
          <DateInput
            value={dated}
            max={indiaDay(new Date())}
            onChange={setDated}
            calendarLabel={t(given ? "oldLoanGiven" : "oldLoanTaken")}
            className={cn(input(tried && dated === ""), "text-sm font-medium")}
          />
        </label>
        <label className={fieldRow}>
          <span>{t(bank ? "oldLoanLastEmi" : "q.dueOn")}</span>
          <DateInput
            value={dueOn}
            min={dated}
            onChange={setDueOn}
            calendarLabel={t(bank ? "oldLoanLastEmi" : "q.dueOn")}
            aria-invalid={dueBad || undefined}
            placeholder="—"
            className={cn(input(dueBad), "text-sm font-medium")}
          />
        </label>
      </div>
      {failed && <FieldMessage className="mt-0">{failed}</FieldMessage>}
    </div>
  );
}
