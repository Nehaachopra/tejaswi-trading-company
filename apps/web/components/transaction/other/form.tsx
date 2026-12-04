"use client";

import { useState } from "react";

import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";

import { ConfirmDialog } from "~/components/ui/confirm-dialog";
import { OtherProvider } from "~/providers/other";

import { EntryNote, EntryPage, NextButton, StepCard, SummaryBar, SummaryCard, SummaryLines } from "../shared/entry-frame";
import { DetailsCard, SaveBlock } from "./details-card";
import { AmountCard, CreditCard, DebitCard } from "./entry-card";
import { type OtherStep, OtherEntryProvider, useOtherEntry, useOtherEntryState } from "./state";

// /transaction/other, the admin's: a journal entry for anything no other page covers, laid out like a receipt: one card
// at a time with Back and Next, and a summary that goes back to any card. 1 the ledger debited, 2 the one credited (our
// own heads only, searched as a payment's Paid to), 3 the amount, 4 why (required), the day and Save. A save goes to its own page. Discarding to open a
// menu starts the form again
export function OtherForm() {
  const [round, setRound] = useState(0);
  return (
    <OtherProvider>
      <OtherEntry key={round} onDiscard={() => setRound((r) => r + 1)} />
    </OtherProvider>
  );
}

// (from a party's dues, Write off: ?debit=badDebts&party=<their id>, both sides picked)
function OtherEntry({ onDiscard }: { onDiscard: () => void }) {
  const params = useSearchParams();
  const party = params.get("party");
  const state = useOtherEntryState({ onDiscard, start: params.get("debit") === "badDebts" && party ? { badDebtOf: party } : undefined });
  return (
    <OtherEntryProvider value={state}>
      <OtherEntryView />
    </OtherEntryProvider>
  );
}

// the page: what shows while it loads or can't, then the card on its own with the summary (an edit: its own title, and
// the question each card's Next asks when its account or amount changed)
export function OtherEntryView({ title }: { title?: string }) {
  const { t, tc, tpf, loading, loadFailed, retryLoad, value, tried, complete, steps, current, index, reachable, summaryOpen, setSummaryOpen, stepName, missingOf, summary, leaveDialog, show, next, asking } =
    useOtherEntry();
  const te = useTranslations("transactions.other.edit");
  const heading = title ?? t("title");

  if (loading)
    return (
      <EntryNote title={heading} loading>
        {tc("looking")}
      </EntryNote>
    );
  if (loadFailed)
    return (
      <EntryNote title={heading} failed onRetry={retryLoad}>
        {t("loadFailed")}
      </EntryNote>
    );

  const lines = (
    <SummaryLines<OtherStep>
      type={heading}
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
      title={heading}
      summaryLabel={tpf("summary")}
      // (on a phone: once anything is answered, a side picked or an amount)
      showBar={value > 0 || summary.some((s) => s.value !== null)}
      bar={
        <SummaryBar label={tpf("summary")} total={value} open={summaryOpen} onToggle={() => setSummaryOpen((o) => !o)}>
          {lines}
        </SummaryBar>
      }
      summary={
        <SummaryCard label={tpf("summary")} total={value}>
          {lines}
        </SummaryCard>
      }
    >
      {leaveDialog}
      {/* an edit changing the amount: old to new, before going on */}
      <ConfirmDialog
        open={asking !== null}
        tone="danger"
        title={te("confirm")}
        body={
          asking && (
            <span className="tabular flex flex-wrap items-baseline justify-between gap-x-4">
              <span>{asking.change.label}</span>
              {/* the amount on one line; an account, the old one struck through on top and the new one under it */}
              {asking.change.money ? (
                <span>
                  <s className="opacity-60">{asking.change.old}</s> <b>{asking.change.now}</b>
                </span>
              ) : (
                <span className="flex flex-col items-end text-right">
                  <s className="opacity-60">{asking.change.old}</s>
                  <b>{asking.change.now}</b>
                </span>
              )}
            </span>
          )
        }
        confirmLabel={te("confirmYes")}
        cancelLabel={te("confirmNo")}
        busy={false}
        onConfirm={() => asking?.answer(true)}
        onCancel={() => asking?.answer(false)}
      />
      <StepCard
        key={current}
        id={current}
        name={stepName(current)}
        onBack={index > 0 ? () => show(steps[index - 1]!) : null}
        onChange={null}
        missing={tried && !complete[current] ? missingOf(current) : null}
        end={current === "details" ? <SaveBlock /> : <NextButton onClick={() => void next()} />}
      >
        {current === "debit" ? <DebitCard /> : current === "credit" ? <CreditCard /> : current === "amount" ? <AmountCard /> : <DetailsCard />}
      </StepCard>
    </EntryPage>
  );
}
