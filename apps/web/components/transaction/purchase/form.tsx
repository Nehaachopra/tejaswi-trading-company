"use client";

import { useLocale } from "next-intl";
import { useState } from "react";

import Link from "~/components/ui/app-link";
import { ChangeAlert } from "~/components/ui/change-alert";
import { ConfirmDialog } from "~/components/ui/confirm-dialog";
import { rupees, titleCase } from "~/lib/format";
import { PurchaseDataProvider } from "~/providers/purchase";

import { partyLabel } from "../../account/party/party-kinds";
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
import { SaleOrderEditForm } from "../sale-order/form";
import { EditOrderButton } from "../shared/edit-order-button";
import { OrderClosed } from "../shared/order-closed";
import { dateLine, placesLine, productsLine, textLine } from "../shared/summary";
import { BillCard } from "./bill-card";
import { CartStage } from "./cart-stage";
import { ChangeAsk } from "./change-ask";
import { DetailsCard, SaveBlock } from "./details-card";
import { MoneyCard } from "./money-card";
import { DueStage } from "./due-stage";
import { PaymentWithSource } from "../shared/payment-with-source";
import { PaymentStage } from "./payment-stage";
import { ProductsStage } from "./products-stage";
import { SourceStage } from "./source-stage";
import {
  type PurchaseStep,
  PurchaseEntryProvider,
  usePurchaseEntry,
  usePurchaseEntryState,
} from "./state";
import { CustomerStage } from "./customer-stage";
import { BalanceMovedAlert } from "../shared/balance-moved";

// /transaction/purchase (from the transaction hub): a purchase, laid out like the sale: one card at a time on the left
// with Back and Next, and a summary on the right (a bar above the card on a phone) that goes back to any card. 1
// Products; 2 Amount: the charges and a cash discount; 3 Cash or credit; 4 Supplier; 5 Payment (cash), then
// Source: where it was paid from; or Due (credit); 6 Bill: its number and photo; 7 Details: vehicle, remarks, the date and Save. A save goes to the purchase's success page.
// A plain purchase (not an arrival) starts on the Bill instead, where Auto fill reads the uploaded bill.
// Discarding to open a menu starts the form again. `orderId` (Record arrival): an arrival on that purchase order
export function PurchaseForm({
  isAdmin,
  orderId = null,
}: {
  isAdmin: boolean;
  orderId?: string | null;
}) {
  const [round, setRound] = useState(0);
  return (
    <PurchaseDataProvider orderId={orderId}>
      <PurchaseEntry
        key={round}
        isAdmin={isAdmin}
        arrival={orderId !== null}
        onDiscard={() => setRound((r) => r + 1)}
      />
    </PurchaseDataProvider>
  );
}

function PurchaseEntry({
  isAdmin,
  arrival,
  onDiscard,
}: {
  isAdmin: boolean;
  arrival: boolean;
  onDiscard: () => void;
}) {
  const state = usePurchaseEntryState({ isAdmin, onDiscard, arrival });
  return (
    <PurchaseEntryProvider value={state}>
      <PurchaseEntryView />
    </PurchaseEntryProvider>
  );
}

// the page: what shows while it loads or can't, then the card on its own with the summary
function PurchaseEntryView() {
  const {
    t,
    ts,
    tc,
    loading,
    loadFailed,
    retryLoad,
    lines,
    packOf,
    total,
    kind,
    tpf,
    advance,
    paid,
    askingAdvance,
    askingFree,
    supplier,
    newSupplier,
    places,
    creditDays,
    billNumber,
    billDay,
    tried,
    complete,
    steps,
    current,
    index,
    reachable,
    summaryOpen,
    setSummaryOpen,
    missingOf,
    leaveDialog,
    balanceMoved,
    checkPayment,
    sameNameDialog,
    show,
    goTo,
    next,
    checking,
    figures,
    isAdmin,
    order,
    askClosed,
    editingOrder,
    openOrderEdit,
    closeOrderEdit,
    othersOpen,
    showItems,
    billFirst,
  } = usePurchaseEntry();
  const locale = useLocale();

  if (loading)
    return (
      <EntryNote title={t("title")} loading>
        {ts("loading")}
      </EntryNote>
    );
  if (loadFailed)
    return (
      <EntryNote title={t("title")} failed onRetry={retryLoad}>
        {ts("loadFailed")}
      </EntryNote>
    );

  // its order was completed or cancelled meanwhile: nothing more can come on it
  if (askClosed && order)
    return (
      <OrderClosed
        title={t("failed")}
        status={askClosed}
        orderHref={`/order/purchase/${order.id}`}
      />
    );

  // the order being edited from its arrival: its edit form in this one's place, what's filled in here kept
  if (editingOrder && order)
    return (
      <>
        {leaveDialog}
        <SaleOrderEditForm
          id={order.id}
          kind="purchase"
          from={{
            back: () => closeOrderEdit(false),
            saved: () => closeOrderEdit(true),
            guard: lines.length === 0,
          }}
        />
      </>
    );

  // a line for each card answered: each item, the total, cash or credit, who it's from, where it was paid from (or the
  // credit period), the bill, then the vehicle and remarks
  // the bill's number (first on a plain purchase, where the Bill stage is)
  const billLine = textLine<PurchaseStep>("billNumber", "bill", t("billNumber"), billNumber || null);
  const summary: SummaryItem<PurchaseStep>[] = [
    ...(billFirst ? [billLine] : []),
    // (a count's purchase has no products card: its items line opens the cart)
    productsLine<PurchaseStep>(
      steps.includes("products") ? "products" : "amount",
      ts("steps.products"),
      lines,
      packOf,
      figures.map((f) => f?.total ?? 0),
    ),
    {
      key: "amount",
      step: "amount",
      heading: ts("steps.amount"),
      value: complete.amount && index > 0 ? rupees(total) : null,
    },
    {
      key: "money",
      step: "money",
      heading: ts("steps.money"),
      value: kind ? ts(`kinds.${kind}`) : null,
    },
    {
      key: "supplier",
      step: "supplier",
      heading: t("steps.supplier"),
      value:
        supplier?.kind === "ledger"
          ? supplier.ledger.party
            ? partyLabel(supplier.ledger.party)
            : supplier.ledger.name
          : supplier?.kind === "party" && newSupplier.name.trim()
            ? titleCase(newSupplier.name)
            : null,
    },
    // credit: the credit period; cash: how much is paid, then where from, a line each
    ...(kind === "credit"
      ? [
          textLine<PurchaseStep>(
            "paid",
            "paid",
            t("steps.due"),
            creditDays ? `${creditDays} ${t("days")}` : null,
          ),
        ]
      : [
          textLine<PurchaseStep>(
            "paid",
            "paid",
            t("steps.paid"),
            complete.paid && index >= steps.indexOf("paid") ? rupees(paid) : null,
          ),
          ...(paid > 0
            ? [placesLine<PurchaseStep>("paid", ts("steps.source"), places, tc("cash"))]
            : []),
        ]),
    // the bill's number; then the date only (the vehicle and remarks stay on the Details stage), as a sale's
    ...(billFirst ? [] : [billLine]),
    dateLine<PurchaseStep>(
      "date",
      "details",
      tc("sum.date"),
      billDay,
      locale,
      current === "details" || !!billNumber,
    ),
  ];
  const linesView = (
    <SummaryLines<PurchaseStep>
      // (an arrival: the order it's from, which opens its page)
      type={
        order
          ? t.rich("typeFromOrder", {
              number: order.orderId,
              link: (chunks) => (
                <Link href={`/order/purchase/${order.id}`} className="underline underline-offset-2">
                  {chunks}
                </Link>
              ),
            })
          : t("title")
      }
      // Edit order (the admin's): the order's own edit form, then back here with the cart as it was
      typeAction={
        order && isAdmin ? (
          <EditOrderButton
            onClick={() => {
              setSummaryOpen(false);
              openOrderEdit();
            }}
          />
        ) : null
      }
      items={summary}
      current={current}
      reachable={reachable}
      onPick={(s) => {
        setSummaryOpen(false);
        goTo(s);
      }}
    />
  );

  // an arrival's Add other products: the products stage's second card, with Back to the order's items
  const onOthers = current === "products" && !!order && othersOpen;

  return (
    <EntryPage
      title={t("title")}
      summaryLabel={ts("summary")}
      // (an arrival's from the start: its order and Edit order are in it)
      showBar={lines.length > 0 || !!order}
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
      {sameNameDialog}
      <ChangeAsk />
      {/* Save refused: the supplier's balance changed meanwhile */}
      {balanceMoved && supplier?.kind === "ledger" && (
        <BalanceMovedAlert
          supplier
          moved={balanceMoved}
          name={titleCase(supplier.ledger.party?.name ?? supplier.ledger.name)}
          onCheck={checkPayment}
        />
      )}
      {/* a ₹0 bill from the discount: asked at Cart's Next whether it all came free */}
      {askingFree && (
        <ChangeAlert
          heading={t("freeTitle")}
          question={t("freeBillAsk")}
          yes={{ label: ts("yes"), onClick: () => askingFree(true) }}
          no={{ label: ts("no"), onClick: () => askingFree(false) }}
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
        key={onOthers ? "others" : current}
        id={current}
        // an arrival's products: Order items, then Other products; a credit purchase's card after the supplier is its Due
        name={
          current === "products" && onOthers
            ? ts("otherProducts")
            : current === "paid" && kind === "credit"
              ? t("steps.due")
              : current === "supplier" || current === "paid" || current === "bill"
                ? t(`steps.${current}`)
                : ts(`steps.${current}`)
        }
        onBack={
          onOthers ? () => showItems(false) : index > 0 ? () => show(steps[index - 1]!) : null
        }
        // someone new being typed in: Change goes back to the search
        // (the supplier stage has its own Change, beside Edit)
        onChange={null}
        // (Details: no line above its foot)
        noLine={current === "details"}
        // a cash purchase's Source heading, level with Payment's, while something's paid
        sideName={current === "paid" && kind === "cash" && paid > 0 ? ts("steps.source") : null}
        // (Products says it itself, under its Cart button)
        missing={tried && !complete[current] && current !== "products" ? missingOf(current) : null}
        // Cash or credit waits for a pick and moves on by itself; Products ends in its own Cart button; Details saves
        end={
          current === "details" ? (
            <SaveBlock />
          ) : current === "money" || current === "products" ? null : (
            <NextButton onClick={() => void next()} busy={checking} />
          )
        }
      >
        {current === "products" ? (
          <ProductsStage />
        ) : current === "amount" ? (
          <CartStage />
        ) : current === "money" ? (
          <MoneyCard />
        ) : current === "supplier" ? (
          <CustomerStage />
        ) : current === "paid" ? (
          kind === "credit" ? (
            <DueStage />
          ) : (
            // Payment, with Source beside it while something's paid
            <PaymentWithSource
              idPrefix="purchase"
              payment={<PaymentStage />}
              source={paid > 0 ? <SourceStage /> : null}
              sourceName={ts("steps.source")}
            />
          )
        ) : current === "bill" ? (
          <BillCard />
        ) : (
          <DetailsCard />
        )}
      </StepCard>
    </EntryPage>
  );
}
