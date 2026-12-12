"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { ConfirmDialog } from "~/components/ui/confirm-dialog";
import { titleCase } from "~/lib/format";
import { PurchaseOrderDataProvider, usePurchaseOrderData } from "~/providers/purchase-order";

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
import { useOrderDoc } from "../order/doc-data";
import type { OrderKind } from "./catalog";
import type { SaleOrderEditSeed } from "./edit-seed";
import { PartyStage } from "./party-stage";
import { RowsStage } from "./rows-stage";
import { type SaleOrderStep, SaleOrderProvider, useSaleOrder, useSaleOrderState } from "./state";

// /transaction/sale-order (from Home): a sale order as it's taken over the phone. One card at a time with the summary
// beside it (a bar above it on a phone): 1 Products, a row per item (category, sub-category, optional brand, pack size,
// price, quantity) beside the amounts; 2 Party, the phone and name, then Save. A save goes to the order's own page;
// discarding to open a menu starts the form again
// `kind` purchase: /transaction/purchase-order, a purchase order the same way (the supplier on the Party stage; each
// row's Current price what a pack last came in at)
export function SaleOrderForm({ isAdmin, kind = "sale" }: { isAdmin: boolean; kind?: OrderKind }) {
  const [round, setRound] = useState(0);
  return (
    <PurchaseOrderDataProvider isAdmin={isAdmin} lastPrices={kind === "purchase"}>
      <SaleOrderEntry key={round} kind={kind} onDiscard={() => setRound((r) => r + 1)} />
    </PurchaseOrderDataProvider>
  );
}

// /order/sale/[id]/edit and /order/purchase/[id]/edit, from Edit order on the order's page: the same form started from
// the order. Its rows still waiting for something, folded, each with only its price and how many are still to go out
// (or come in) to change; rows can be added (a purchase order's with + Category … + Pack size, as in Add) and deleted;
// the customer (or supplier) stays. One stage, then Save, back to its page. Only while it's pending
// `from`: opened from a dispatch on the order, in its place: Back on top (changes asked about first), and Save, go back
// to it. `guard`: leaving the page asks (off while the dispatch itself asks)
export type EditFrom = { back: () => void; saved: () => void; guard: boolean };
export function SaleOrderEditForm({ id, kind = "sale", from = null }: { id: string; kind?: OrderKind; from?: EditFrom | null }) {
  const [round, setRound] = useState(0);
  return (
    <PurchaseOrderDataProvider isAdmin lastPrices={kind === "purchase"}>
      <SaleOrderEditGate key={round} id={id} kind={kind} from={from} onDiscard={() => setRound((r) => r + 1)} />
    </PurchaseOrderDataProvider>
  );
}

// the order and the products first; then the form, started from the order
function SaleOrderEditGate({ id, kind, from, onDiscard }: { id: string; kind: OrderKind; from: EditFrom | null; onDiscard: () => void }) {
  const t = useTranslations("orders");
  const read = useOrderDoc(kind, id);
  const data = usePurchaseOrderData();
  const title = t("edit.title");
  if (read.loading || data.loading)
    return (
      <EntryNote title={title} loading>
        {t("loading")}
      </EntryNote>
    );
  if (read.loadFailed || !read.doc || data.loadFailed)
    return (
      <EntryNote title={title} failed onRetry={() => window.location.reload()}>
        {t("loadFailed")}
      </EntryNote>
    );
  if (read.doc.order.status !== "pending") return <EntryNote title={title}>{t("edit.notPending")}</EntryNote>;
  return <SaleOrderEntry onDiscard={onDiscard} kind={kind} from={from} edit={{ id, lines: read.doc.order.lines }} />;
}

function SaleOrderEntry({ onDiscard, edit = null, kind = "sale", from = null }: { onDiscard: () => void; edit?: SaleOrderEditSeed | null; kind?: OrderKind; from?: EditFrom | null }) {
  const state = useSaleOrderState({ onDiscard, edit, kind, from });
  return (
    <SaleOrderProvider value={state}>
      <SaleOrderView />
    </SaleOrderProvider>
  );
}

// the page: what shows while it loads or can't, then the card on its own with the summary
function SaleOrderView() {
  const { t, editing, sale, back, askBack, answerBack, askCancel, answerCancel, cancelling, loading, loadFailed, retryLoad, namesOf, rows, name, picked, total, itemsOnly, tried, complete, steps, current, index, reachable, summaryOpen, setSummaryOpen, stepName, missingOf, leaveDialog, show, next } = useSaleOrder();
  const title = t(editing ? "edit.title" : sale ? "titleSale" : "titlePurchase");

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
                above: namesOf(r).category,
                name: namesOf(r).sub,
                nameEnd: namesOf(r).pack,
                amount: `× ${(Number(r.quantity) || 0).toLocaleString("en-IN")}`,
              },
            ]
          : [],
      ),
    },
    // (Edit: the customer stays, so no Party line)
    ...(editing
      ? []
      : [{ key: "party", step: "party" as const, heading: stepName("party"), value: partyName ? titleCase(partyName) : null }]),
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
      {/* Back to the dispatch with something changed: keep editing, or discard it */}
      <ConfirmDialog
        open={askBack}
        tone="danger"
        title={t("edit.leaveTitle")}
        body={t("edit.leaveBody")}
        confirmLabel={t("edit.leaveDiscard")}
        cancelLabel={t("edit.leaveStay")}
        busy={false}
        onConfirm={() => answerBack(true)}
        onCancel={() => answerBack(false)}
      />
      {/* Edit's Save with no rows left: cancel the order? */}
      <ConfirmDialog
        open={askCancel}
        mustAnswer
        tone="danger"
        title={t("edit.emptyTitle")}
        body={t("edit.emptyBody")}
        confirmLabel={t("edit.emptyYes")}
        cancelLabel={t("edit.emptyNo")}
        busy={cancelling}
        onConfirm={() => void answerCancel(true)}
        onCancel={() => void answerCancel(false)}
      />
      <StepCard
        key={current}
        id={current}
        // the stage's own heading: Products, Party details (as the summary's)
        name={stepName(current)}
        onBack={index > 0 ? () => show(steps[index - 1]!) : back}
        onChange={null}
        missing={tried && !complete[current] ? missingOf(current) : null}
        // (Edit: Save on its one stage)
        end={current === "party" || editing ? <SaveButton /> : <NextButton onClick={next} />}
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
