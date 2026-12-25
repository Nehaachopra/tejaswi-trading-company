"use client";

import { IndianRupee } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ComponentProps, useState } from "react";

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
// The form's state lives with the payment or receipt, so it stays while the stages change. The Dues page's + Old due
// uses it too, for any kind: `plain` is a debtor's or creditor's due (a party, how much, billed on, due by; no terms)
export function useOldLoan(given: boolean, plain: "debtor" | "creditor" | null = null) {
  const { add, refreshAfterOld } = useAddOldDue();
  const [who, setWho] = useState<LedgerChoice>(null);
  const [newParty, setNewParty] = useState<PartyDraft>(() => emptyParty());
  const [amount, setAmount] = useState("");
  // when it was taken or given: picked, never filled in
  const [dated, setDated] = useState("");
  // a loan we gave is always to a person
  const [lender, setLender] = useState<Lender | null>(given || plain ? "individual" : null);
  const [bankLender, setBankLender] = useState<LenderDraft>(emptyLender);
  const [terms, setTerms] = useState<LoanDraft>(emptyLoan);
  const [dueOn, setDueOn] = useState("");
  // a bank's or NBFC's loan we took: paid back with interest and repayments, or a number of EMIs (its EMI amount kept
  // with the lender, as the lender's loan has it)
  // (none picked until tapped: never chosen for the user)
  const [repayment, setRepayment] = useState<"interest" | "emi" | null>(null);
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
    (plain
      ? !dueBad
      : bank !== null && !given && repayment === null
        ? false
        : emiLoan
        ? Number(bankLender.emi) > 0 && Number(emiCount) > 0
        : !Object.values(loanProblems(terms)).some(Boolean) && !dueBad);

  // what comes under the source (who, a lender, the amount and terms): cleared when the source changes
  const resetBelow = () => {
    setWho(null);
    setNewParty(emptyParty());
    setBankLender(emptyLender());
    setAmount("");
    setDated("");
    setTerms(emptyLoan());
    setDueOn("");
    setRepayment(null);
    setEmiCount("");
    setFailed(null);
  };
  // a fresh form, each time + Old loan is tapped
  const reset = () => {
    setWho(null);
    setNewParty(emptyParty());
    setAmount("");
    setDated("");
    setLender(given || plain ? "individual" : null);
    setBankLender(emptyLender());
    setTerms(emptyLoan());
    setDueOn("");
    setRepayment(null);
    setEmiCount("");
    setFailed(null);
  };

  // a loan we gave, as a receipt sends it to be added in its own save: who (picked, or someone new), how much, when,
  // and its terms (null until both parts are done)
  const receiptInput = () =>
    given && whoDone && termsDone
      ? {
          partyLedgerId: who?.kind === "ledger" ? who.ledger.id : null,
          newParty: who?.kind === "party" ? partyInput(newParty) : null,
          amount: value,
          dated,
          dueOn: dueOn || null,
          ...loanInput(terms),
        }
      : null;

  // adds it: the new loan's id, or null when it couldn't be added (the reason shows on Loan terms)
  const save = async (): Promise<string | null> => {
    setFailed(null);
    if (!whoDone || !termsDone || add.isPending) return null;
    try {
      const due = await add.mutateAsync({
        kind: plain ?? (given ? "loanGiven" : "loanTaken"),
        partyLedgerId: !bank && who?.kind === "ledger" ? who.ledger.id : null,
        newParty: !bank && who?.kind === "party" ? partyInput(newParty) : null,
        // (its EMI only on an EMI loan)
        lender: bank ? { ...lenderInput(bankLender, bank), emiAmount: emiLoan ? Number(bankLender.emi) : null } : null,
        amount: value,
        dated,
        // a debtor's or creditor's: no terms; an EMI loan: its EMIs, no rate or due date
        ...(plain
          ? { dueOn: dueOn || null, interestRate: null, frequency: null, emiCount: null }
          : emiLoan
            ? { dueOn: null, interestRate: null, frequency: null, emiCount: Number(emiCount) }
            : { dueOn: dueOn || null, ...loanInput(terms), emiCount: null }),
        lenderType: given || plain ? null : lender,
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
    plain,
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
    receiptInput,
  };
}
export type OldLoan = ReturnType<typeof useOldLoan>;

// Paid to's part: "Old loan" with Change (back to the open loans) on top (none without `onChange`, as the Dues page's
// popup), the source (an accordion), then who
export function OldLoanWho({
  loan,
  tried,
  newPartyDetails,
  onChange,
  markTried,
  oneColumn = false,
  keepUntilSaved = false,
  hold = null,
}: {
  // a loan we gave: the picked person's details changed with Edit kept by the form and saved only with it (a receipt)
  hold?: ComponentProps<typeof PartyEditor>["hold"];
  // the party search's matches in one column (the Dues page's popup)
  oneColumn?: boolean;
  // nothing new is added on its own (the Dues page's popup): a new individual or bank/NBFC lender has no Save of its
  // own, and goes in with the old due when it's saved
  keepUntilSaved?: boolean;
  loan: OldLoan;
  tried: boolean;
  // the form's own way of taking someone new, so it works the same here
  newPartyDetails: (
    draft: PartyDraft,
    setDraft: React.Dispatch<React.SetStateAction<PartyDraft>>,
    match: Pickable | null,
    pickMatch: (m: Pickable) => void,
  ) => React.ReactNode;
  // Change on "Old loan": back to the open loans (none: no "Old loan" card)
  onChange?: () => void;
  // the form's red marks turned on (a new individual's Save)
  markTried: () => void;
}) {
  const t = useTranslations("transactions.chat");
  const tl = useTranslations("transactions.loan");
  const {
    given,
    plain,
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
      {onChange && (
        <PickedCard oneLine onChange={onChange}>
          <span className="min-w-0 flex-1 truncate font-semibold">{t("oldLoan")}</span>
        </PickedCard>
      )}
      {/* first, for a loan we took, the kind of lender as buttons (as a loan received's Received from): it decides the
          TDS, and the rest of the form follows it */}
      {!given && !plain && (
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
          stepwise={!keepUntilSaved}
          oneColumn={oneColumn}
        />
      )}

      {/* an individual we took it from: as a loan received's, the search (Edit on the one picked), someone new with
          Cancel and Save */}
      {!given && !plain && !keepUntilSaved && lender === "individual" && (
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
            oneColumn={oneColumn}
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

      {/* a loan we gave (or a debtor's or creditor's due): an existing party or someone new */}
      {(given || plain || (keepUntilSaved && lender === "individual")) && (
        // as a new supplier's Paid to: the search, then "New party" with Change over their details
        <PartySearchView
          search={{
            purpose: "receipt",
            receiptKind: given || plain ? "customer" : "loanTaken",
            value: who,
            onChange: (c) => {
              setWho(c);
              setEditingWho(false);
              if (c?.kind === "party") setNewParty(emptyParty());
            },
            canAdd: true,
            oneColumn,
            placeholder: t("hints.from"),
            // a loan we gave: Edit on the one picked, as a loan received's lender
            onEdit: given && who?.kind === "ledger" && who.ledger.party ? () => setEditingWho(true) : undefined,
          }}
          // their details in the popup card, as a loan received's lender's: personal details with Next, then the
          // billing address only with Save
          editor={
            given && who?.kind === "ledger" && who.ledger.party
              ? {
                  open: editingWho,
                  ledger: who.ledger,
                  setLedger: (ledger) => setWho({ kind: "ledger", ledger }),
                  close: () => setEditingWho(false),
                  popup: true,
                  noShipping: true,
                  hold,
                }
              : null
          }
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
// (`oneColumn`: one field to a row, the Dues page's popup)
export function OldLoanTerms({ loan, tried, oneColumn = false }: { loan: OldLoan; tried: boolean; oneColumn?: boolean }) {
  return <TermsParts loan={loan} tried={tried} oneColumn={oneColumn} />;
}

// a heading inside the card, as the card's own
const HEADING = "text-xs font-semibold uppercase tracking-[0.08em] opacity-60";

// an old loan, as a loan received's Loan terms: how much is left and when it was taken (or given); then a bank's or NBFC's
// says how it's paid back (Loan type: interest and repayments, or EMIs) over a Loan terms heading; then its interest (the rate, how often, Due back by) or its EMIs (the EMI, how many). Every box has its button beside it (a
// mic, or the app's calendar); its Next adds it
function TermsParts({ loan, tried, oneColumn }: { loan: OldLoan; tried: boolean; oneColumn: boolean }) {
  // two fields to a row on a wide screen, or one to a row
  const twoUp = oneColumn ? "" : "sm:grid-cols-2";
  const t = useTranslations("transactions.chat");
  const tr = useTranslations("transactions.receipt.form");
  const {
    given,
    plain,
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
      {/* how much is left on it, and when it was taken */}
      <div className={cn("grid items-start gap-x-6 gap-y-3", twoUp)}>
        <label className={fieldRow}>
          <span>
            {t("loanAmount")}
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
            {t(plain ? "oldDueBilled" : given ? "oldLoanGiven" : "oldLoanTaken")}
            <RequiredMark />
          </span>
          <DateInput
            value={dated}
            max={indiaDay(new Date())}
            onChange={setDated}
            calendar
            calendarBeside
            calendarLabel={t(plain ? "oldDueBilled" : given ? "oldLoanGiven" : "oldLoanTaken")}
            aria-invalid={(tried && dated === "") || undefined}
            className={input(tried && dated === "")}
          />
        </label>
      </div>

      {/* the rest (loan type, terms, due date) once the day it was given or taken is picked */}
      {dated !== "" && (
        <>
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
              {tried && repayment === null && <FieldMessage className="mt-0">{tr("pickLoanType")}</FieldMessage>}
              {repayment !== null && <h3 className={HEADING}>{tr("loanTermsHeading")}</h3>}
            </>
          )}

          {/* a bank's or NBFC's: its terms only once the loan type is picked */}
          {bank && repayment === null ? null : bank && repayment === "emi" ? (
            // EMIs: the EMI and how many
            <div className={cn("grid items-start gap-x-6 gap-y-3", twoUp)}>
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
              {!plain && (
                <LoanTerms oneToRow={oneColumn} draft={terms} onChange={(patch) => setTerms((d) => ({ ...d, ...patch }))} tried={tried} />
              )}
              {/* Due back by on the left, the day on the app's calendar on the right (its × takes it off) */}
              <div className={cn("grid gap-x-6", twoUp)}>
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
        </>
      )}
      {failed && <FieldMessage className="mt-0">{failed}</FieldMessage>}
    </div>
  );
}

