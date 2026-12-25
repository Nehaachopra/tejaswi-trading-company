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
import { emptyLoan, LoanTerms } from "../loans/loan-terms";
import { PickMenu } from "../../stock/pick-menu";
import { fieldRow } from "../shared/form-basics";
import { BalanceMovedAlert } from "../shared/balance-moved";
import { LoanDueMovedAlert } from "./loan-due-moved";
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
import { BorrowerCards } from "./loan-borrower";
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
    loanDueMoved,
    loanDueBefore,
    loanEdit,
    loanMove,
    askingOnTop,
  } = useReceiptEntry();
  // the person lending to us, as a picked ledger names them
  const fromName = from?.kind === "ledger" ? titleCase((from.ledger.party?.name ?? from.ledger.name).toLowerCase()) : "";
  const lenderCity = from?.kind === "ledger" && from.ledger.party?.city ? titleCase(from.ledger.party.city.toLowerCase()) : "";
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
      {/* Save refused: what we owe the person on their loans grew meanwhile. Total loan due as shown and as now, then
          back to Amount to check it */}
      {loanDueMoved && <LoanDueMovedAlert moved={loanDueMoved} name={fromName} onCheck={checkAmount} />}
      {sameName.dialog}
      {/* a person already lending to us: whether this loan comes on top, asked before going on */}
      <ConfirmDialog
        open={askingOnTop !== null}
        tone="plain"
        title={t("onTopAsk.title")}
        // their full name, their town (when saved), what we owe them, and this loan
        body={t(lenderCity ? "onTopAsk.body" : "onTopAsk.bodyNoCity", {
          name: fromName,
          city: lenderCity,
          due: rupees(loanDueBefore),
          // (an edit raising the loan: only what more comes in now)
          amount: rupees(loanEdit ? loanMove : total),
        })}
        sideBySide
        confirmLabel={t("onTopAsk.yes")}
        cancelLabel={t("onTopAsk.no")}
        busy={false}
        onConfirm={() => askingOnTop?.(true)}
        onCancel={() => askingOnTop?.(false)}
      />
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
        onBack={index > 0 ? () => show(steps[index - 1]!) : null}
        onChange={changeOf(current)}
        // Details: the day and Save sit in the foot, with no line above them
        noLine={current === "details"}
        // a customer's and a loan received's: the Source heading, level with the Amount's, once there's something to
        // receive
        sideName={current === "amount" && (kind === "customer" || kind === "loanTaken") && value > 0 ? ts("steps.source") : null}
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
      // (a loan repaid: the borrower, settled oldest first; interest received: its loan)
      return kind === "loanReturned" ? (
        <BorrowerCards />
      ) : loanOf ? (
        <LoanCards />
      ) : kind === "loanTaken" ? (
        <LoanTakenFrom />
      ) : (
        <FromPicker />
      );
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
        <LoanTakenWithSource />
      ) : kind === "loanReturned" ? (
        <LoanReturnedWithSource />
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

// a loan received's Amount, as a customer's: its rows, with Source beside them while there's something to receive
function LoanTakenWithSource() {
  const { value } = useReceiptEntry();
  const ts = useTranslations("transactions.sale");
  return (
    <PaymentWithSource
      idPrefix="loan-taken"
      payment={<LoanTakenAmount />}
      source={value > 0 ? <SourceStage /> : null}
      sourceName={ts("steps.source")}
    />
  );
}

// a loan repaid's Amount, as a loan received's: its rows, with Source beside them while there's something to receive
function LoanReturnedWithSource() {
  const { value } = useReceiptEntry();
  const ts = useTranslations("transactions.sale");
  return (
    <PaymentWithSource
      idPrefix="loan-returned"
      payment={<LoanReturnedAmount />}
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
    accountTaken,
  } = useReceiptEntry();
  const to = useTranslations("transactions.other.loan");
  // an old loan being added: its amount, date and terms
  if (loanOf && addingOldLoan) return <OldLoanTerms loan={oldLoan} tried={tried} />;
  const dueBad = dueOn !== "" && dueOn < day;
  const noEmi = tried && !(Number(bankLender.emi) > 0);
  const noCount = tried && !(Number(emiCount) > 0);
  // another loan type: its terms start again (interest, how often, due date, EMI and how many)
  const pickLoanType = (r: "interest" | "emi" | null) => {
    if (!r || r === repayment) return;
    setRepayment(r);
    setTerms(emptyLoan());
    setDueOn("");
    setBankLender((d) => ({ ...d, emi: "" }));
    setEmiCount("");
  };
  return (
    <>
      {/* a bank's or NBFC's loan: its account number there and how it's paid back (Loan type, a dropdown) on one line,
          then its terms under them (the card's own Loan terms heading on top) */}
      {bankLoan && (
        <>
          <div className="grid items-start gap-x-6 gap-y-3 sm:grid-cols-2">
            {/* (one of the lender's open loans has it: red at once, the reason under it) */}
            <AccountField
              value={bankLender.account}
              onChange={(account) => setBankLender((d) => ({ ...d, account }))}
              invalid={(tried && !ACCOUNT_RE.test(bankLender.account)) || accountTaken}
              error={accountTaken ? to("accountTaken") : null}
            />
            <div className={fieldRow}>
              <span>
                {t("loanType")}
                <RequiredMark />
              </span>
              {/* nothing picked for the user: the terms come once one is selected */}
              <span className="flex min-w-0 flex-col gap-1">
                <PickMenu
                  label={t("loanType")}
                  current={repayment ? t(`repayments.${repayment}`) : t("selectLoanType")}
                  options={(["interest", "emi"] as const).map((r) => ({ id: r, name: t(`repayments.${r}`) }))}
                  picked={repayment}
                  onPick={pickLoanType}
                  invalid={tried && repayment === null}
                  matchWidth
                />
                {tried && repayment === null && <FieldMessage className="mt-0">{t("pickLoanType")}</FieldMessage>}
              </span>
            </div>
          </div>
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
