"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { ConfirmDialog } from "~/components/ui/confirm-dialog";
import { DrawingProvider } from "~/providers/drawing";

import { EntryNote, EntryPage, NextButton, StepCard, SummaryBar, SummaryCard, SummaryLines } from "../shared/entry-frame";
import { AmountCard } from "./amount-card";
import { DetailsCard, SaveBlock } from "./details-card";
import { KindCard } from "./kind-card";
import { CartStage } from "./cart-stage";
import { ProductsStage } from "./products-stage";
import { type DrawingStep, DrawingEntryProvider, useDrawingEntry, useDrawingEntryState } from "./state";

// /transaction/drawing (the admin's): what the owner takes out for themselves, one card at a time with Back and Next,
// and a summary that goes back to any card. 1 Money or Goods (a chip moves on); 2 money: the amount and where it's
// taken from (never more than it holds); goods: the products, as a sale's (a cart, godowns), valued at cost; 3 the
// remarks, the day and Save. A save goes to its own page. Discarding to open a menu starts the form again
export function DrawingForm() {
  const [round, setRound] = useState(0);
  return (
    <DrawingProvider>
      <DrawingEntry key={round} onDiscard={() => setRound((r) => r + 1)} />
    </DrawingProvider>
  );
}

function DrawingEntry({ onDiscard }: { onDiscard: () => void }) {
  const state = useDrawingEntryState({ onDiscard });
  return (
    <DrawingEntryProvider value={state}>
      <DrawingEntryView />
    </DrawingEntryProvider>
  );
}

// the page: what shows while it loads or can't, then the card on its own with the summary (`title`: an edit's, from
// History)
export function DrawingEntryView({ title: ownTitle }: { title?: string }) {
  const { t, tc, tpf, loading, loadFailed, retryLoad, total, tried, complete, steps, current, index, reachable, summaryOpen, setSummaryOpen, stepName, missingOf, summary, leaveDialog, show, next, moneyChanges, askingMoney } =
    useDrawingEntry();
  const te = useTranslations("history.contra.edit");
  const title = ownTitle ?? t("title");

  if (loading)
    return (
      <EntryNote title={title} loading>
        {tc("looking")}
      </EntryNote>
    );
  if (loadFailed)
    return (
      <EntryNote title={title} failed onRetry={retryLoad}>
        {t("loadFailed")}
      </EntryNote>
    );

  const lines = (
    <SummaryLines<DrawingStep>
      type={t("title")}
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
      showBar={total > 0}
      bar={
        <SummaryBar label={tpf("summary")} total={total} open={summaryOpen} onToggle={() => setSummaryOpen((o) => !o)}>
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
      {/* an edit changing money drawn: what changes, old to new, red Yes beside Go back */}
      <ConfirmDialog
        open={askingMoney !== null}
        tone="danger"
        title={te(
          moneyChanges.some((c) => c.key === "amount")
            ? moneyChanges.length > 1
              ? "confirmTitle.both"
              : "confirmTitle.amount"
            : "confirmTitle.account",
        )}
        body={
          <span className="flex flex-col gap-1.5">
            {moneyChanges.map((c) => (
              <span key={c.key} className="tabular flex flex-wrap items-baseline justify-between gap-x-4">
                <span>{c.label}</span>
                {/* where it came out of: the old one struck through on top, the new one under it */}
                {c.key !== "amount" ? (
                  <span className="flex flex-col items-end">
                    <s className="opacity-60">{c.old}</s>
                    <b>{c.now}</b>
                  </span>
                ) : (
                  <span>
                    <s className="opacity-60">{c.old}</s> <b>{c.now}</b>
                  </span>
                )}
              </span>
            ))}
          </span>
        }
        confirmLabel={te("confirmYes")}
        cancelLabel={te("confirmNo")}
        busy={false}
        onConfirm={() => askingMoney?.(true)}
        onCancel={() => askingMoney?.(false)}
      />
      <StepCard
        key={current}
        id={current}
        name={stepName(current)}
        onBack={index > 0 ? () => show(steps[index - 1]!) : null}
        onChange={null}
        missing={tried && !complete[current] ? missingOf() : null}
        // Products names its own parts further down
        hideName={current === "products"}
        // the kind's chips move on by themselves, and the products stage's Items | Total button: no Next under them
        end={current === "details" ? <SaveBlock /> : current === "kind" || current === "products" ? null : <NextButton onClick={() => void next()} />}
      >
        {current === "kind" ? (
          <KindCard />
        ) : current === "amount" ? (
          <AmountCard />
        ) : current === "products" ? (
          <ProductsStage />
        ) : current === "cart" ? (
          <CartStage />
        ) : (
          <DetailsCard />
        )}
      </StepCard>
    </EntryPage>
  );
}
