"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import Link from "~/components/ui/app-link";
import { ConfirmDialog } from "~/components/ui/confirm-dialog";
import { ChangeAlert } from "~/components/ui/change-alert";

import { rupees, titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";
import { SaleDataProvider } from "~/providers/sale";

import { SaleOrderEditForm } from "../sale-order/form";
import type { ExchangeHandoff } from "../sale-return/state";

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
import { EditOrderButton } from "../shared/edit-order-button";
import { OrderClosed } from "../shared/order-closed";
import { BalanceMovedAlert } from "../shared/balance-moved";
import { OrderMoves } from "../shared/order-moves";
import { dateLine, placesLine, productsLine, textLine } from "../shared/summary";
import { SECTION_TITLE } from "../../account/party/party-fields";
import { CartStage } from "./cart-stage";
import { ChangeAsk } from "./change-ask";
import { CustomerStage } from "./customer-stage";
import { DueStage } from "./due-stage";
import { DetailsCard, SaveBlock } from "./details-card";
import { MoneyCard } from "./money-card";
import { ProductsStage } from "./products-stage";
import { PaymentStage } from "./payment-stage";
import { SourceStage } from "./source-stage";
import { type SaleStep, SaleEntryProvider, useSaleEntry, useSaleEntryState } from "./state";

// /transaction/sale (from the transaction hub): a sale, laid out like a payment: one card at a time on the left with
// Back and Next, and a summary on the right (a bar above the card on a phone) that goes back to any card. 1 Products:
// the cart above every pack size that can be sold; 2 Amount: the charges and a cash discount; 3 Cash or credit; 4
// Customer; 5 Received (cash only): what came in and where; 6 Details: the day, vehicle, remarks and Save. A save goes to the sale's success page. Discarding to open a menu
// starts the form again. With `exchange` it's an exchange's new sale (from a sale return): to the same buyer, the return
// counted as received, and its Save saves both; Back on its first card goes back to the return
export function SaleForm({
  isAdmin,
  orderId = null,
  exchange = null,
  onExchangeBack,
}: {
  isAdmin: boolean;
  orderId?: string | null;
  exchange?: ExchangeHandoff | null;
  onExchangeBack?: () => void;
}) {
  const [round, setRound] = useState(0);
  return (
    <SaleDataProvider orderId={orderId} exchangePartyId={exchange?.customer?.partyId ?? null}>
      <SaleEntry
        key={round}
        isAdmin={isAdmin}
        exchange={exchange}
        onExchangeBack={onExchangeBack}
        onDiscard={() => setRound((r) => r + 1)}
      />
    </SaleDataProvider>
  );
}

// the form itself, inside SaleDataProvider: a new sale, or an exchange's
export function SaleEntry({
  isAdmin,
  exchange = null,
  onExchangeBack,
  onDiscard,
}: {
  isAdmin: boolean;
  exchange?: ExchangeHandoff | null;
  onExchangeBack?: () => void;
  onDiscard: () => void;
}) {
  const state = useSaleEntryState({ isAdmin, exchange, onDiscard });
  return (
    <SaleEntryProvider value={state}>
      <SaleEntryView onExchangeBack={onExchangeBack} />
    </SaleEntryProvider>
  );
}

// the page: what shows while it loads or can't, then the card on its own with the summary
function SaleEntryView({ onExchangeBack }: { onExchangeBack?: () => void }) {
  const {
    t,
    tc,
    loading,
    loadFailed,
    retryLoad,
    moves,
    closeMoves,
    lines,
    packOf,
    total,
    kind,
    advance,
    askingAdvance,
    askingFree,
    balanceMoved,
    checkPayment,
    dueNow,
    gridPlaces,
    customer,
    received,
    newParty,
    buyerName,
    buyerNeeded,
    saving,
    day,
    vehicle,
    remarks,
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
    sameNameDialog,
    show,
    goTo,
    next,
    figures,
    exchange,
    order,
    askClosed,
    othersOpen,
    showItems,
    isAdmin,
    openOrderEdit,
    editingOrder,
    closeOrderEdit,
    checking,
  } = useSaleEntry();
  // an exchange's page is named for the sale it's against
  const title = exchange ? t("exchange.title", { number: exchange.saleAssignedId }) : t("title");
  const locale = useLocale();
  const tr = useTranslations("transactions.receipt.form");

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

  // its order was completed or cancelled meanwhile: nothing more can go on it
  if (askClosed && order)
    return (
      <OrderClosed
        title={t("changed.closed.title")}
        status={askClosed}
        orderHref={`/order/sale/${order.id}`}
      />
    );

  // the order being edited from its dispatch: its edit form in this one's place, what's filled in here kept
  if (editingOrder && order)
    return (
      <>
        {leaveDialog}
        <SaleOrderEditForm
          id={order.id}
          from={{
            back: () => closeOrderEdit(false),
            saved: () => closeOrderEdit(true),
            guard: lines.length === 0,
          }}
        />
      </>
    );

  // a line for each card answered: each item (a small photo, its name, its quantity), the total, cash (with where it
  // came into) or credit, then who bought it
  const into = gridPlaces.filter((p) => p.amount > 0);
  const summary: SummaryItem<SaleStep>[] = [
    // (a count's sale has no products card: its items line opens the cart)
    productsLine<SaleStep>(
      steps.includes("products") ? "products" : "amount",
      t("steps.products"),
      lines,
      packOf,
      figures.map((f) => f?.total ?? 0),
    ),
    {
      key: "amount",
      step: "amount",
      heading: t("steps.amount"),
      value: complete.amount && index > 0 ? rupees(total) : null,
    },
    // an exchange: the return, counted as received
    ...(exchange
      ? [
          {
            key: "exchange",
            step: "amount" as const,
            heading: t("exchange.return"),
            value: `− ${rupees(exchange.total)}`,
          },
        ]
      : []),
    {
      key: "money",
      step: "money",
      heading: t("steps.money"),
      value: kind ? t(`kinds.${kind}`) : null,
    },
    {
      key: "customer",
      step: "customer",
      heading: t("steps.customer"),
      value:
        customer?.kind === "ledger"
          ? customer.ledger.party
            ? partyLabel(customer.ledger.party)
            : customer.ledger.name
          : customer?.kind === "party" && newParty.name.trim()
            ? titleCase(newParty.name)
            : buyerNeeded && buyerName.trim()
              ? titleCase(buyerName)
              : null,
    },
    // credit: what they'll owe; cash: how much is received, then where it came into, a line each
    ...(kind === "credit"
      ? [
          textLine<SaleStep>(
            "received",
            "received",
            t("steps.due"),
            current === "received" || current === "details" ? rupees(dueNow) : null,
          ),
        ]
      : [
          textLine<SaleStep>(
            "received",
            "received",
            t("steps.received"),
            complete.received && index >= steps.indexOf("received") ? rupees(received) : null,
          ),
          ...(received > 0
            ? [placesLine<SaleStep>("received", t("steps.source"), into, tc("cash"))]
            : []),
        ]),
    // the date only (the vehicle and remarks stay on the Details stage)
    dateLine<SaleStep>(
      "date",
      "details",
      tc("sum.date"),
      day,
      locale,
      current === "details" || !!remarks.trim() || !!vehicle,
    ),
  ];
  const linesView = (
    <SummaryLines<SaleStep>
      // (a dispatch: the order it's from, which opens its page)
      type={
        order
          ? t.rich("typeFromOrder", {
              number: order.orderId,
              link: (chunks) => (
                <Link href={`/order/sale/${order.id}`} className="underline underline-offset-2">
                  {chunks}
                </Link>
              ),
            })
          : title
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

  // a dispatch's Add other products: the products stage's second card, with Back to the order's items
  const onOthers = current === "products" && !!order && othersOpen;

  return (
    <EntryPage
      title={title}
      summaryLabel={t("summary")}
      // (a dispatch's from the start: its order and Edit order are in it)
      showBar={lines.length > 0 || !!order}
      bar={
        <SummaryBar
          label={t("summary")}
          total={total}
          open={summaryOpen}
          onToggle={() => setSummaryOpen((o) => !o)}
        >
          {linesView}
        </SummaryBar>
      }
      summary={
        <SummaryCard label={t("summary")} total={total}>
          {linesView}
        </SummaryCard>
      }
    >
      {leaveDialog}
      {sameNameDialog}
      {/* an item whose stock or price changed, or that was made inactive, meanwhile */}
      <ChangeAsk />
      <OrderMoves moves={moves} closeMoves={closeMoves} packOf={packOf} />
      {/* a ₹0 bill: asked at Cart's Next whether it all goes free */}
      {/* Save refused: the customer's balance changed meanwhile. Their old due and advance as shown and as now, then
          back to Payment to check it */}
      {balanceMoved && (
        <BalanceMovedAlert
          moved={balanceMoved}
          name={
            customer?.kind === "ledger"
              ? titleCase(customer.ledger.party?.name ?? customer.ledger.name)
              : ""
          }
          onCheck={checkPayment}
        />
      )}
      {askingFree && (
        <ChangeAlert
          heading={t("sellFreeTitle")}
          question={t("freeBillAsk")}
          yes={{ label: t("yes"), onClick: () => askingFree(true) }}
          no={{ label: t("no"), onClick: () => askingFree(false) }}
        />
      )}
      {/* an advance in the amount: asked before going on, with the customer's full name */}
      <ConfirmDialog
        open={askingAdvance !== null}
        tone="plain"
        title={tr("advanceAsk.title")}
        sideBySide
        body={t("advanceAsk", {
          amount: rupees(advance),
          name:
            customer?.kind !== "ledger"
              ? ""
              : titleCase(customer.ledger.party?.name ?? customer.ledger.name),
        })}
        confirmLabel={tr("advanceAsk.yes")}
        cancelLabel={tr("advanceAsk.no")}
        busy={false}
        onConfirm={() => askingAdvance?.(true)}
        onCancel={() => askingAdvance?.(false)}
      />
      <StepCard
        key={onOthers ? "others" : current}
        id={current}
        // a dispatch's products: Order items, then Other products; a credit sale's card after the customer is its Due
        name={t(
          onOthers
            ? "otherProducts"
            : current === "received" && kind === "credit"
              ? "steps.due"
              : `steps.${current}`,
        )}
        // (an exchange's first card goes back to its return)
        onBack={
          onOthers
            ? () => showItems(false)
            : index > 0
              ? () => show(steps[index - 1]!)
              : (onExchangeBack ?? null)
        }
        // (not while the sale is saving)
        backDisabled={saving}
        // a cash sale's Source heading, level with Payment's, while there's something to receive
        sideName={current === "received" && kind === "cash" && received > 0 ? t("steps.source") : null}
        // someone new being typed in: Change goes back to the search (as a receipt's); not for an order's buyer, who
        // stays the order's
        // (the customer stage has its own Change, beside Edit)
        onChange={null}
        // (the products and the cart say it themselves, under their Cart button and Next)
        missing={
          tried && !complete[current] && current !== "products"
            ? missingOf(current)
            : null
        }
        // Cash or credit waits for a pick and moves on by itself; the Products card's Items | Total row moves on; Details
        // saves
        end={
          current === "details" ? (
            <SaveBlock />
          ) : current === "amount" ? (
            <NextButton onClick={() => void next()} busy={checking} />
          ) : current === "money" || current === "products" ? null : (
            <NextButton onClick={() => void next()} />
          )
        }
      >
        {current === "products" ? (
          <ProductsStage />
        ) : current === "amount" ? (
          <CartStage />
        ) : current === "money" ? (
          <MoneyCard />
        ) : current === "customer" ? (
          <CustomerStage />
        ) : current === "received" && kind === "credit" ? (
          <DueStage />
        ) : current === "received" ? (
          // (experiment) Payment, with Source in its empty right half on a computer; on a phone under it, once there is
          // something to receive
          <div className="flex flex-col gap-6 sm:grid sm:gap-0">
            <div className="min-w-0 sm:[grid-area:1/1]">
              <PaymentStage />
            </div>
            {/* only while there's something to receive: its heading, then where it came in */}
            {received > 0 && (
              <section aria-labelledby="sale-source-title" className="flex min-w-0 flex-col gap-3 sm:ml-[calc(50%+1.5rem)] sm:[grid-area:1/1]">
                {/* (on a wider screen it sits level with Payment's, in the card's heading row) */}
                <h3 id="sale-source-title" className={cn(SECTION_TITLE, "sm:sr-only")}>
                  {t("steps.source")}
                </h3>
                <SourceStage />
              </section>
            )}
          </div>
        ) : (
          <DetailsCard />
        )}
      </StepCard>
    </EntryPage>
  );
}
