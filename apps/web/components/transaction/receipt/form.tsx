"use client";

import { useTranslations } from "next-intl";

import { FieldMessage } from "~/components/ui/field-message";
import { IndianRupee } from "lucide-react";
import { useState } from "react";

import { ConfirmDialog } from "~/components/ui/confirm-dialog";
import { DateInput } from "~/components/ui/date-input";
import { NumberInput } from "~/components/ui/number-input";
import { MicButton } from "~/components/ui/mic-button";
import { RequiredMark } from "~/components/ui/required-mark";
import { wordsToNumber } from "~/lib/number-words";
import { rupees, titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";
import { ReceiptProvider } from "~/providers/receipt";

import {
  draftUntouched as untouched,
  emptyDraft as emptyParty,
} from "../../account/party/party-fields";
import { ACCOUNT_RE, AccountField, emptyLender } from "../loans/lender-fields";
import { LoanTerms } from "../loans/loan-terms";
import { fieldRow } from "../shared/form-basics";
import { BalanceMovedAlert } from "../shared/balance-moved";
import { OldLoanTerms } from "../loans/old-loan-form";
import {
  EntryNote,
  EntryPage,
  NextButton,
  StepCard,
  SummaryBar,
  SummaryCard,
  SummaryLines,
} from "../shared/entry-frame";
import { AmountCard } from "./amount-card";
import { CapitalAmount } from "./capital-amount";
import { CustomerAmount } from "./customer-amount";
import { SourceStage } from "./source-stage";
import { PaymentWithSource } from "../shared/payment-with-source";
import { InterestReceivedAmount } from "./interest-amount";
import { LoanReturnedAmount } from "./loan-returned-amount";
import { LoanTakenAmount } from "./loan-taken-amount";
import { OtherIncomeAmount } from "./other-income-amount";
import { DetailsCard, SaveBlock } from "./details-card";
import { BuyerPicker, FromPicker, LoanCards } from "./received-from";
import { LoanTakenFrom } from "./loan-lender";
import { chip, input, KINDS, type Step } from "./shared";
import { ReceiptEntryProvider, useReceiptEntry, useReceiptEntryState } from "./state";

// /transaction/receipt: money coming in, one card at a time with Back and Next (Next only once the card is filled in),
// and a summary of the answers that goes back to any card: 1 what it was received for; 2 who it came from (a party
// found or added, a lender, the open loan, a ledger); 3 a loan's terms; 4 the amount with any TDS they deducted, and
// where it came into (cash, a bank account or both, split over accounts, each with how it came in); 5 each reference
// and the remarks, then the day and Save last. A save goes to the receipt's own page. Discarding to open a menu starts
// the form again
export function ReceiptForm({ isAdmin }: { isAdmin: boolean }) {
  const [round, setRound] = useState(0);
  return (
    <ReceiptProvider>
      <ReceiptEntry key={round} isAdmin={isAdmin} onDiscard={() => setRound((r) => r + 1)} />
    </ReceiptProvider>
  );
}

function ReceiptEntry({ isAdmin, onDiscard }: { isAdmin: boolean; onDiscard: () => void }) {
  const state = useReceiptEntryState({ isAdmin, onDiscard });
  return (
    <ReceiptEntryProvider value={state}>
      <ReceiptEntryView />
    </ReceiptEntryProvider>
  );
}

// the page: what shows while it loads or can't, then the card on its own with the summary (`title`: an edit's, from
// History)
export function ReceiptEntryView({ title: ownTitle }: { title?: string }) {
  const {
    t,
    tr,
    tc,
    tpf,
    sameName,
    loading,
    loadFailed,
    retryLoad,
    kind,
    tried,
    total,
    value,
    complete,
    steps,
    current,
    index,
    reachable,
    summaryOpen,
    setSummaryOpen,
    stepName,
    missingOf,
    changeOf,
    summary,
    leaveDialog,
    show,
    next,
    advance,
    askingAdvance,
    bankLoan,
    addingOldLoan,
    balanceMoved,
    checkAmount,
    from,
  } = useReceiptEntry();
  const ts = useTranslations("transactions.sale");
  const title = ownTitle ?? tr("title");

  // the bank accounts and balances first, so where it came into shows what each holds from the start
  if (loading)
    return (
      <EntryNote title={title} loading>
        {tc("looking")}
      </EntryNote>
    );
  // they couldn't be had, even after the retries: say so, and Try again
  if (loadFailed)
    return (
      <EntryNote title={title} failed onRetry={retryLoad}>
        {t("loadFailed")}
      </EntryNote>
    );

  const lines = (
    <SummaryLines
      type={tr("title")}
      items={summary}
      current={current}
      reachable={reachable}
      onPick={(s) => {
        setSummaryOpen(false);
        show(s);
      }}
    />
  );
  return (
    <EntryPage
      title={title}
      summaryLabel={tpf("summary")}
      showBar={kind !== null}
      bar={
        <SummaryBar
          label={tpf("summary")}
          total={total}
          open={summaryOpen}
          onToggle={() => setSummaryOpen((o) => !o)}
        >
          {lines}
        </SummaryBar>
      }
      summary={
        <SummaryCard label={tpf("summary")} total={total}>
          {lines}
        </SummaryCard>
      }
    >
      {leaveDialog}
      {/* Save refused: the customer's balance changed meanwhile. Their old due and advance as shown and as now, then
          back to Amount to check it */}
      {balanceMoved && (
        <BalanceMovedAlert
          moved={balanceMoved}
          name={from?.kind === "ledger" ? titleCase((from.ledger.party?.name ?? from.ledger.name).toLowerCase()) : ""}
          onCheck={checkAmount}
        />
      )}
      {sameName.dialog}
      {/* an advance in the amount: asked before going on */}
      <ConfirmDialog
        open={askingAdvance !== null}
        tone="plain"
        title={t("advanceAsk.title")}
        body={t("advanceAsk.body", { amount: rupees(advance) })}
        confirmLabel={t("advanceAsk.yes")}
        cancelLabel={t("advanceAsk.no")}
        busy={false}
        onConfirm={() => askingAdvance?.(true)}
        onCancel={() => askingAdvance?.(false)}
      />
      <StepCard
        key={current}
        id={current}
        name={stepName(current)}
        // a bank's or NBFC's loan terms: Loan type is the card's first heading, its own name kept for screen readers
        hideName={current === "terms" && bankLoan !== null && !addingOldLoan}
        onBack={index > 0 ? () => show(steps[index - 1]!) : null}
        onChange={changeOf(current)}
        // Details: the day and Save sit in the foot, with no line above them
        noLine={current === "details"}
        // a customer's: the Source heading, level with the Amount's, once there's something to receive
        sideName={current === "amount" && kind === "customer" && value > 0 ? ts("steps.source") : null}
        missing={tried && !complete[current] ? missingOf(current) : null}
        // the last card saves; Received for moves on by itself when a chip is picked, and an old loan being added has
        // its own Add instead
        end={
          current === "details" ? (
            <SaveBlock />
          ) : current === "kind" ? null : (
            <NextButton onClick={() => void next()} />
          )
        }
      >
        <CardBody step={current} />
      </StepCard>
    </EntryPage>
  );
}

// what a card holds
function CardBody({ step }: { step: Step }) {
  const { loanOf, kind } = useReceiptEntry();
  switch (step) {
    case "kind":
      return <KindChips />;
    // who it came from: the open loan, a lender, or a party or ledger found (or added)
    case "from":
      return loanOf ? <LoanCards /> : kind === "loanTaken" ? <LoanTakenFrom /> : <FromPicker />;
    // a scrap sale: who bought it
    case "buyer":
      return <BuyerPicker />;
    case "terms":
      return <TermsCard />;
    // how much, any TDS they deducted, and where it came into
    case "amount":
    case "into":
      // a customer's: laid out as a payment's against a due
      // (a loan received: as a loan given's payment)
      // (a loan repaid to us, interest received: as their payments; capital: as a loan received, Capital for Loan due;
      // other income: Amount and To receive, a scrap sale's GST in its breakup)
      return kind === "customer" ? (
        <CustomerWithSource />
      ) : kind === "loanTaken" ? (
        <LoanTakenAmount />
      ) : kind === "loanReturned" ? (
        <LoanReturnedAmount />
      ) : kind === "interestReceived" ? (
        <InterestReceivedAmount />
      ) : kind === "capital" ? (
        <CapitalAmount />
      ) : kind === "otherIncome" ? (
        <OtherIncomeAmount />
      ) : (
        <AmountCard />
      );
    // each reference and the remarks
    case "details":
      return <DetailsCard />;
  }
}

// a customer's Amount, as a sale's Payment: its rows, with Source beside them while there's something to receive
function CustomerWithSource() {
  const { value } = useReceiptEntry();
  const ts = useTranslations("transactions.sale");
  return (
    <PaymentWithSource
      idPrefix="receipt"
      payment={<CustomerAmount />}
      source={value > 0 ? <SourceStage /> : null}
      sourceName={ts("steps.source")}
    />
  );
}

// what it was received for; a change asks who it came from (and what follows) again
function KindChips() {
  const {
    t,
    tk,
    kind,
    setKind,
    from,
    setFrom,
    newParty,
    setNewParty,
    setLender,
    setBankLender,
    pendingParty,
    setPendingLender,
    setPendingParty,
    setLoan,
    setLoanSearch,
    setAddingOldLoan,
    setAmount,
    filledFor,
    autoFilled,
    show,
  } = useReceiptEntry();
  return (
    <div
      role="radiogroup"
      aria-label={t("steps.kind")}
      className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap"
    >
      {KINDS.map((k) => (
        <button
          key={k}
          type="button"
          role="radio"
          aria-checked={kind === k}
          onClick={() => {
            // the same one again: on to the next card with everything kept (capital has no ledger to pick),
            // except a new party, new ledger or old loan left empty, which goes back to the search (an old loan's
            // form only lives while its card is open, so it's empty by now)
            if (k === kind) {
              if (from?.kind === "party" && untouched(newParty) && !pendingParty) setFrom(null);
              if (from?.kind === "new" && from.name.trim() === "") setFrom(null);
              setAddingOldLoan(false);
              return show(k === "capital" ? "amount" : "from");
            }
            setKind(k);
            setFrom(null);
            setNewParty(emptyParty());
            setLender(null);
            setBankLender(emptyLender());
            setPendingLender(null);
            setPendingParty(null);
            setLoan(null);
            setLoanSearch("");
            setAddingOldLoan(false);
            // another kind starts with no amount (a pick fills it in again)
            setAmount("");
            filledFor.current = null;
            autoFilled.current = false;
            show(k === "capital" ? "amount" : "from");
          }}
          className={chip(kind === k)}
        >
          {tk(k)}
        </button>
      ))}
    </div>
  );
}

// a loan we took: its interest, how often it's paid, and when it's due back (if ever)
function TermsCard() {
  const {
    t,
    tc,
    terms,
    setTerms,
    dueOn,
    setDueOn,
    day,
    tried,
    loanOf,
    addingOldLoan,
    oldLoan,
    bankLoan,
    repayment,
    setRepayment,
    emiCount,
    setEmiCount,
    bankLender,
    setBankLender,
  } = useReceiptEntry();
  // an old loan being added: its amount, date and terms
  if (loanOf && addingOldLoan) return <OldLoanTerms loan={oldLoan} tried={tried} />;
  const dueBad = dueOn !== "" && dueOn < day;
  const noEmi = tried && !(Number(bankLender.emi) > 0);
  const noCount = tried && !(Number(emiCount) > 0);
  // a heading inside the card, as the card's own
  const heading = "text-xs font-semibold uppercase tracking-[0.08em] opacity-60";
  return (
    <>
      {/* a bank's or NBFC's loan: its account number there first (as Others' loan terms ask it), then how it's paid
          back, under its Loan type heading */}
      {bankLoan && (
        <>
          <div className="grid items-start gap-x-6 gap-y-3 sm:grid-cols-2">
            <AccountField
              value={bankLender.account}
              onChange={(account) => setBankLender((d) => ({ ...d, account }))}
              invalid={tried && !ACCOUNT_RE.test(bankLender.account)}
            />
          </div>
          <h3 className={heading}>{t("loanType")}</h3>
          <div role="radiogroup" aria-label={t("loanType")} className="flex flex-wrap gap-2">
            {(["interest", "emi"] as const).map((r) => (
              <button
                key={r}
                type="button"
                role="radio"
                aria-checked={repayment === r}
                onClick={() => setRepayment(r)}
                className={chip(repayment === r)}
              >
                {t(`repayments.${r}`)}
              </button>
            ))}
          </div>
          {/* nothing picked for the user: the terms come once the loan type is tapped */}
          {tried && repayment === null && <FieldMessage className="mt-0">{t("pickLoanType")}</FieldMessage>}
          {repayment !== null && <h3 className={heading}>{t("loanTermsHeading")}</h3>}
        </>
      )}

      {bankLoan && repayment === null ? null : bankLoan && repayment === "emi" ? (
        // EMIs: the EMI and how many, a row each
        <div className="grid items-start gap-x-6 gap-y-3 sm:grid-cols-2">
          <label className={fieldRow}>
            <span>
              {t("emiAmount")}
              <RequiredMark />
            </span>
            {/* the box, the mic beside it */}
            <span className="flex min-w-0 items-center gap-2">
              <span className="relative block min-w-0 flex-1">
                <IndianRupee className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2" aria-hidden />
                <NumberInput
                  value={bankLender.emi}
                  onChange={(emi) => setBankLender((d) => ({ ...d, emi }))}
                  decimals={2}
                  maxDigits={13}
                  placeholder="0"
                  aria-invalid={noEmi || undefined}
                  className={cn(input(noEmi), "tabular pl-9 text-right")}
                />
              </span>
              <MicButton
                throughPauses
                onText={(said) => {
                  const n = wordsToNumber(said);
                  if (n !== null && n > 0) setBankLender((d) => ({ ...d, emi: String(n) }));
                }}
              />
            </span>
          </label>
          <label className={fieldRow}>
            <span>
              {t("emiCount")}
              <RequiredMark />
            </span>
            <span className="flex min-w-0 items-center gap-2">
              <NumberInput
                value={emiCount}
                onChange={setEmiCount}
                maxDigits={3}
                max={600}
                placeholder="0"
                aria-invalid={noCount || undefined}
                className={cn(input(noCount), "tabular min-w-0 flex-1 text-right")}
              />
              <MicButton
                throughPauses
                onText={(said) => {
                  const n = wordsToNumber(said);
                  if (n !== null && Number.isInteger(n) && n > 0 && n <= 600) setEmiCount(String(n));
                }}
              />
            </span>
          </label>
        </div>
      ) : (
        <>
          <LoanTerms draft={terms} onChange={(patch) => setTerms((d) => ({ ...d, ...patch }))} tried={tried} />
          {/* Due back by on the left, the day on the app's calendar on the right */}
          <div className="grid gap-x-6 sm:grid-cols-2">
            <label className={fieldRow}>
              <span>{tc("q.dueOn")}</span>
              <DateInput
                value={dueOn}
                min={day}
                onChange={setDueOn}
                calendar
                calendarBeside
                // (optional: its × takes it off)
                clearLabel={t("clearDueOn")}
                calendarLabel={tc("q.dueOn")}
                aria-invalid={dueBad || undefined}
                className={input(dueBad)}
              />
            </label>
          </div>
        </>
      )}
    </>
  );
}
