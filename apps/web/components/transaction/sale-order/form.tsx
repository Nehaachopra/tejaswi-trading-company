"use client";

import { useState } from "react";

import { titleCase } from "~/lib/format";
import { PurchaseOrderDataProvider } from "~/providers/purchase-order";

import {
  EntryNote,
  EntryPage,
  NextButton,
  StepCard,
  type SummaryItem,
  SummaryBar,
  SummaryCard,
  SummaryLines,
} from "../shared/entry-frame";
import { SaveTotalButton } from "../order/new/details-card";
import { packKeyLabel } from "./catalog";
import { PartyStage } from "./party-stage";
import { RowsStage } from "./rows-stage";
import { type SaleOrderStep, SaleOrderProvider, useSaleOrder, useSaleOrderState } from "./state";

// /transaction/sale-order (from Home): a sale order as it's taken over the phone. One card at a time with the summary
// beside it (a bar above it on a phone): 1 Products, a row per item (category, sub-category, optional brand, pack size,
// price, quantity) beside the amounts; 2 Party, the phone and name, then Save. A save goes to the order's own page;
// discarding to open a menu starts the form again
export function SaleOrderForm({ isAdmin }: { isAdmin: boolean }) {
  const [round, setRound] = useState(0);
  return (
    <PurchaseOrderDataProvider isAdmin={isAdmin}>
      <SaleOrderEntry key={round} onDiscard={() => setRound((r) => r + 1)} />
    </PurchaseOrderDataProvider>
  );
}

function SaleOrderEntry({ onDiscard }: { onDiscard: () => void }) {
  const state = useSaleOrderState({ onDiscard });
  return (
    <SaleOrderProvider value={state}>
      <SaleOrderView />
    </SaleOrderProvider>
  );
}

// the page: what shows while it loads or can't, then the card on its own with the summary
function SaleOrderView() {
  const { t, loading, loadFailed, retryLoad, catalog, rows, name, picked, total, itemsOnly, tried, complete, steps, current, index, reachable, summaryOpen, setSummaryOpen, stepName, missingOf, leaveDialog, show, next } = useSaleOrder();
  const title = t("titleSale");

  if (loading)
    return (
      <EntryNote title={title} loading>
        {t("loading")}
      </EntryNote>
    );
  if (loadFailed)
    return (
      <EntryNote title={title} failed onRetry={retryLoad}>
        {t("loadFailed")}
      </EntryNote>
    );

  // a line for each stage answered: each row with a pack size (its category over its sub-category and pack size, and
  // × quantity on the right), then who it's for
  const partyName = picked ? (picked.party?.name ?? picked.name) : name.trim();
  const summary: SummaryItem<SaleOrderStep>[] = [
    {
      key: "products",
      step: "products",
      heading: stepName("products"),
      value: rows.flatMap((r) =>
        r.pack
          ? [
              {
                above: catalog.categoryName(r.categoryId),
                name: catalog.subCategoryName(r.categoryId, r.subCategoryId),
                nameEnd: packKeyLabel(r.pack),
                amount: `× ${(Number(r.quantity) || 0).toLocaleString("en-IN")}`,
              },
            ]
          : [],
      ),
    },
    { key: "party", step: "party", heading: stepName("party"), value: partyName ? titleCase(partyName) : null },
  ];
  const linesView = (
    <SummaryLines<SaleOrderStep>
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
      summaryLabel={t("summary")}
      showBar
      bar={
        <SummaryBar label={t("summary")} total={itemsOnly ? null : total} open={summaryOpen} onToggle={() => setSummaryOpen((o) => !o)}>
          {linesView}
        </SummaryBar>
      }
      summary={
        <SummaryCard label={t("summary")} total={itemsOnly ? null : total}>
          {linesView}
        </SummaryCard>
      }
    >
      {leaveDialog}
      <StepCard
        key={current}
        id={current}
        // the stage's own heading: Products, Party details (as the summary's)
        name={stepName(current)}
        onBack={index > 0 ? () => show(steps[index - 1]!) : null}
        onChange={null}
        missing={tried && !complete[current] ? missingOf(current) : null}
        end={current === "party" ? <SaveButton /> : <NextButton onClick={next} />}
      >
        {current === "products" ? <RowsStage /> : <PartyStage />}
      </StepCard>
    </EntryPage>
  );
}

// Save with the order's total on it, and why a save failed
function SaveButton() {
  const { total, itemsOnly, saving, save, saveError } = useSaleOrder();
  return <SaveTotalButton total={itemsOnly ? null : total} saving={saving} onSave={() => void save()} error={saveError} />;
}
