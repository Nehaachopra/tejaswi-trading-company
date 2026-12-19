"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { ConfirmDialog } from "~/components/ui/confirm-dialog";
import { dayInWords } from "~/components/ui/date-input";
import { rupees, titleCase } from "~/lib/format";
import { usePurchaseForEdit, useSavePurchaseEdit } from "~/providers/purchase-edit";
import { useReturnSources } from "~/providers/sale-return";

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
import { FixedPartyStage } from "../shared/fixed-party-stage";
import { placesLine, productsLine, textLine } from "../shared/summary";
import { BillCard } from "./bill-card";
import { CartStage } from "./cart-stage";
import { DetailsCard, SaveBlock } from "./details-card";
import { PaymentWithSource } from "../shared/payment-with-source";
import { PaymentStage } from "./payment-stage";
import { SourceStage } from "./source-stage";
import {
  type EditStep,
  PurchaseEditProvider,
  usePurchaseEdit,
  usePurchaseEditState,
} from "./state";
import { BalanceMovedAlert } from "../shared/balance-moved";

// /history/[id]/edit for a purchase, from Edit purchase on its page (the admin's), as an edited sale: 1 Cart: each
// item's cost (quantities as saved), the discount and charges; 2 Supplier: only their
// details can change; 3 the payment (when the total changed; cash or credit stays as saved) and its source; 4 Bill: its
// number and photo; 5 Details: vehicle, remarks, the date and Save. Saved over
// it and back to it in History; discarding starts it again from the saved purchase
export function PurchaseEditForm({ id }: { id: string }) {
  const [round, setRound] = useState(0);
  return <EditLoader key={round} id={id} onDiscard={() => setRound((r) => r + 1)} />;
}

// the purchase as the form opened it (a change made elsewhere meanwhile is asked about at Save, never slipped in), with
// what was typed before it opened again
type Opened = Pick<
  Parameters<typeof usePurchaseEditState>[0],
  "purchase" | "products" | "typed"
> & { round: number };

// waits for the purchase, the products (to name and picture its items) and cash and the banks, then opens the stages
function EditLoader({ id, onDiscard }: { id: string; onDiscard: () => void }) {
  const te = useTranslations("transactions.purchase.edit");
  const ts = useTranslations("transactions.sale");
  const sources = useReturnSources();
  const read = usePurchaseForEdit(id);
  const { saveEdit, saving, saved } = useSavePurchaseEdit();
  const title = te("title");
  const [opened, setOpened] = useState<Opened | null>(null);
  const loading = sources.loading || read.loading;
  if (!opened && !loading && !sources.loadFailed && !read.loadFailed && read.purchase)
    setOpened({
      round: 0,
      purchase: read.purchase,
      // (with its items deleted since)
      products: [...sources.products, ...read.purchase.deletedProducts],
      typed: null,
    });

  if (!opened && loading)
    return (
      <EntryNote title={title} loading>
        {ts("loading")}
      </EntryNote>
    );
  if (!opened)
    return (
      <EntryNote
        title={title}
        failed
        onRetry={() => {
          sources.retry();
          read.retry();
        }}
      >
        {ts("loadFailed")}
      </EntryNote>
    );
  return (
    <EditEntry
      key={opened.round}
      purchase={opened.purchase}
      products={opened.products}
      typed={opened.typed}
      reload={read.reload}
      onReopen={(now, typed) =>
        setOpened({
          round: opened.round + 1,
          purchase: now,
          products: [...opened.products, ...now.deletedProducts],
          typed,
        })
      }
      money={sources.money}
      saveEdit={saveEdit}
      saving={saving}
      saved={saved}
      onDiscard={onDiscard}
    />
  );
}

// the state, made once, for every stage
function EditEntry(props: Parameters<typeof usePurchaseEditState>[0]) {
  const state = usePurchaseEditState(props);
  return (
    <PurchaseEditProvider value={state}>
      <EditView />
    </PurchaseEditProvider>
  );
}

// the page: the stage on its own with Back and Next, and the summary
function EditView() {
  const {
    t,
    te,
    ts,
    tc,
    tpf,
    locale,
    purchase,
    lines,
    packOf,
    figures,
    total,
    credit,
    moving,
    places,
    owedAfter,
    billNumber,
    billDay,
    vehicle,
    remarks,
    current,
    index,
    steps,
    reachable,
    summaryOpen,
    setSummaryOpen,
    show,
    next,
    tried,
    complete,
    missingOf,
    advance,
    askingAdvance,
    supplierEdit,
    holdSupplier,
    leaveDialog,
    balanceMoved,
    checkPayment,
    editMovedDialog,
  } = usePurchaseEdit();
  const title = te("title");

  // the summary, as a purchase's: the items, the total, cash or credit and what moves (or what we'll owe), the bill,
  // then the vehicle and remarks
  const summary: SummaryItem<EditStep>[] = [
    productsLine<EditStep>(
      "cart",
      ts("steps.products"),
      lines.map((l) => ({
        productId: l.productId,
        quantity: String(purchase.lines.find((s) => s.productId === l.productId)?.quantity ?? 0),
      })),
      packOf,
      figures.map((f) => f.total),
    ),
    { key: "amount", step: "cart", heading: ts("steps.amount"), value: rupees(total) },
    // cash or credit, as saved (shown only)
    ...(steps.includes("payment")
      ? [textLine<EditStep>("money", "payment", ts("steps.money"), ts(`kinds.${purchase.kind}`))]
      : []),
    // who it's from (fixed)
    textLine<EditStep>("party", "supplier", t("steps.supplier"), titleCase(purchase.supplier.name)),
    ...(steps.includes("payment")
      ? [
          textLine<EditStep>(
            "payment",
            "payment",
            credit ? ts("leftDue") : t("toPayAmount"),
            index < steps.indexOf("payment") ? null : rupees(credit ? owedAfter : moving),
          ),
          // where it was paid from (or came into), once it moves now
          ...(!credit && moving > 0
            ? [placesLine<EditStep>("payment", ts("steps.source"), places, tc("cash"))]
            : []),
        ]
      : []),
    textLine<EditStep>("bill", "bill", t("billNumber"), billNumber || null),
    textLine<EditStep>("vehicle", "details", ts("vehicle"), vehicle || null),
    textLine<EditStep>("remarks", "details", tc("q.remarks"), remarks.trim() || null),
    // the date, on Details as a sale's (it's the bill's date too)
    {
      key: "date",
      step: "details",
      heading: tc("sum.date"),
      value: billDay ? dayInWords(billDay, locale) : null,
    },
  ];
  const linesView = (
    <SummaryLines<EditStep>
      type={title}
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
      summaryLabel={ts("summary")}
      showBar
      bar={
        <SummaryBar
          label={ts("summary")}
          total={total}
          open={summaryOpen}
          onToggle={() => setSummaryOpen((o) => !o)}
        >
          {linesView}
        </SummaryBar>
      }
      summary={
        <SummaryCard label={ts("summary")} total={total}>
          {linesView}
        </SummaryCard>
      }
    >
      {leaveDialog}
      {/* Save refused: someone else changed the purchase meanwhile */}
      {editMovedDialog}
      {/* Save refused: the supplier's balance changed meanwhile */}
      {balanceMoved && (
        <BalanceMovedAlert
          supplier
          moved={balanceMoved}
          name={titleCase(purchase.supplier.name)}
          onCheck={checkPayment}
        />
      )}
      {/* an advance in what's paid: asked before going on */}
      <ConfirmDialog
        open={askingAdvance !== null}
        tone="plain"
        title={tpf("advanceAsk.title")}
        body={tpf("advanceAsk.body", { amount: rupees(advance) })}
        confirmLabel={tpf("advanceAsk.yes")}
        cancelLabel={tpf("advanceAsk.no")}
        busy={false}
        onConfirm={() => askingAdvance?.(true)}
        onCancel={() => askingAdvance?.(false)}
      />
      <StepCard
        key={current}
        id={current}
        name={
          current === "cart"
            ? ts("steps.amount")
            : current === "supplier"
              ? t("steps.supplier")
              : current === "payment"
                ? credit
                  ? ts("steps.due")
                  : t("steps.paid")
                : current === "bill"
                  ? t("steps.bill")
                  : ts("steps.details")
        }
        onBack={index > 0 ? () => show(steps[index - 1]!) : null}
        onChange={null}
        // (Details: no line above its foot)
        noLine={current === "details"}
        // a cash Payment's Source heading, level with Payment's, while money moves
        sideName={current === "payment" && !credit && moving > 0 ? ts("steps.source") : null}
        missing={tried && !complete[current] ? missingOf(current) : null}
        // Details saves
        end={current === "details" ? <SaveBlock /> : <NextButton onClick={() => void next()} />}
      >
        {current === "cart" ? (
          <CartStage />
        ) : current === "supplier" ? (
          // who it's from, fixed: only their details can change
          <FixedPartyStage
            side="supplier"
            partyId={purchase.supplier.partyId}
            name={purchase.supplier.name}
            held={supplierEdit}
            onHold={holdSupplier}
          />
        ) : current === "payment" && !credit ? (
          // Payment, with Source beside it while money moves
          <PaymentWithSource
            idPrefix="purchase-edit"
            payment={<PaymentStage />}
            source={moving > 0 ? <SourceStage /> : null}
            sourceName={ts("steps.source")}
          />
        ) : current === "payment" ? (
          <PaymentStage />
        ) : current === "bill" ? (
          <BillCard />
        ) : (
          <DetailsCard />
        )}
      </StepCard>
    </EntryPage>
  );
}
