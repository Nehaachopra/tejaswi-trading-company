"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { rupees, titleCase } from "~/lib/format";
import { useSaleEditSources, useSaleForEdit, useSaveSaleEdit } from "~/providers/sale-edit";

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
import { dateLine, placesLine, productsLine, textLine } from "../shared/summary";
import { CartStage } from "./cart-stage";
import { CustomerStage } from "./customer-stage";
import { DetailsStage } from "./details-stage";
import { PaymentWithSource } from "../shared/payment-with-source";
import { PaymentStage } from "./payment-stage";
import { SourceStage } from "./source-stage";
import { ChangeAlert } from "~/components/ui/change-alert";
import { ConfirmDialog } from "~/components/ui/confirm-dialog";

import { BalanceMovedAlert } from "../shared/balance-moved";
import { type EditStep, SaleEditProvider, useSaleEdit, useSaleEditState } from "./state";

// /history/[id]/edit, from Edit sale on the sale's page (the admin's): the sale's own stages with only what can change:
// 1 Cart: each item's price (quantities, charges and discount as saved); 2 Payment: the bill's rows, and what's received
// now (cash), then its Source; 3 Details: the date and Save. Between them, always, who it's for: only their details can change. The summary as a sale's. Saved over it and back to it in History;
// discarding starts it again from the saved sale
export function SaleEditForm({ id }: { id: string }) {
  const [round, setRound] = useState(0);
  return <EditLoader key={round} id={id} onDiscard={() => setRound((r) => r + 1)} />;
}

// the sale as the form opened it (a change made elsewhere meanwhile is asked about at Save, never slipped in), with what
// was typed before it opened again
type Opened = Pick<
  Parameters<typeof useSaleEditState>[0],
  "sale" | "ledger" | "products" | "typed"
> & { round: number };

// waits for the sale, its customer and the products (to name and price its items), then opens the stages
function EditLoader({ id, onDiscard }: { id: string; onDiscard: () => void }) {
  const t = useTranslations("transactions.sale");
  const data = useSaleEditSources();
  const read = useSaleForEdit(id);
  const { saveEdit, saving, saved } = useSaveSaleEdit();
  const title = t("edit.title");
  const [opened, setOpened] = useState<Opened | null>(null);
  const loading = data.loading || read.loading;
  if (!opened && !loading && !read.loadFailed && read.sale && data.products && data.banks)
    setOpened({
      round: 0,
      sale: read.sale,
      ledger: read.ledger,
      // (with its items deleted since)
      products: [...data.products, ...read.sale.deletedProducts],
      typed: null,
    });

  if (!opened && loading)
    return (
      <EntryNote title={title} loading>
        {t("loading")}
      </EntryNote>
    );
  if (!opened)
    return (
      <EntryNote
        title={title}
        failed
        onRetry={() => {
          data.retry();
          read.retry();
        }}
      >
        {t("loadFailed")}
      </EntryNote>
    );
  return (
    <EditEntry
      key={opened.round}
      sale={opened.sale}
      ledger={opened.ledger}
      products={opened.products}
      typed={opened.typed}
      reload={read.reload}
      onReopen={(now, typed) =>
        setOpened({
          round: opened.round + 1,
          ...now,
          products: [...opened.products, ...now.sale.deletedProducts],
          typed,
        })
      }
      banks={data.banks ?? []}
      saveEdit={saveEdit}
      saving={saving}
      saved={saved}
      onDiscard={onDiscard}
    />
  );
}

// the state, made once, for every stage
function EditEntry(props: Parameters<typeof useSaleEditState>[0]) {
  const state = useSaleEditState(props);
  return (
    <SaleEditProvider value={state}>
      <EditView />
    </SaleEditProvider>
  );
}

// the page: the stage on its own with Back and Next, and the summary
function EditView() {
  const {
    t,
    tc,
    sale,
    lines,
    packOf,
    figures,
    total,
    dueNow,
    received,
    movingLabel,
    gridPlaces,
    advance,
    askingAdvance,
    credit,
    buyer,
    day,
    current,
    index,
    steps,
    reachable,
    summaryOpen,
    setSummaryOpen,
    show,
    next,
    askingFree,
    back,
    tried,
    complete,
    missingOf,
    leaveDialog,
    balanceMoved,
    checkPayment,
    editMovedDialog,
  } = useSaleEdit();
  const locale = useLocale();
  const tr = useTranslations("transactions.receipt.form");
  const title = t("edit.title");

  // the summary, as a sale's: the items, the total, cash or credit, who bought it, what stays owed, the date
  const summary: SummaryItem<EditStep>[] = [
    productsLine<EditStep>(
      "cart",
      t("steps.products"),
      lines.map((l) => ({
        productId: l.productId,
        quantity: String(sale.lines.find((s) => s.productId === l.productId)?.quantity ?? 0),
      })),
      packOf,
      figures.map((f) => f.total),
    ),
    { key: "amount", step: "cart", heading: t("steps.amount"), value: rupees(total) },
    // cash or credit, as saved (shown only)
    textLine<EditStep>("money", "payment", t("steps.money"), t(`kinds.${sale.kind}`)),
    // the sale's customer, or the walk-in as changed
    textLine<EditStep>(
      "customer",
      "customer",
      t("steps.customer"),
      titleCase(sale.customer?.name ?? buyer.name) || null,
    ),
    // what we're owed after it (credit), or what moves now and where it came in
    ...(steps.includes("payment")
      ? [
          textLine<EditStep>(
            "payment",
            "payment",
            credit ? t("leftDue") : movingLabel,
            index < steps.indexOf("payment") ? null : rupees(credit ? dueNow : received),
          ),
        ]
      : []),
    ...(received > 0
      ? [placesLine<EditStep>("payment", t("steps.source"), gridPlaces, tc("cash"))]
      : []),
    dateLine<EditStep>("date", "details", tc("sum.date"), day, locale, true),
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
      summaryLabel={t("summary")}
      showBar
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
      {/* Save refused: someone else changed the sale meanwhile */}
      {editMovedDialog}
      {/* Save refused: the customer's balance changed meanwhile */}
      {balanceMoved && sale.customer && (
        <BalanceMovedAlert
          moved={balanceMoved}
          name={titleCase(sale.customer.name)}
          onCheck={checkPayment}
        />
      )}
      {/* a ₹0 bill from the discount: asked at Cart's Next whether it all goes free */}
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
          name: titleCase(sale.customer?.name ?? ""),
        })}
        confirmLabel={tr("advanceAsk.yes")}
        cancelLabel={tr("advanceAsk.no")}
        busy={false}
        onConfirm={() => askingAdvance?.(true)}
        onCancel={() => askingAdvance?.(false)}
      />
      <StepCard
        key={current}
        id={current}
        // credit: the stage after the customer is its Due
        name={t(
          current === "cart"
            ? "steps.amount"
            : current === "payment"
              ? credit
                ? "steps.due"
                : "steps.received"
              : `steps.${current}`,
        )}
        onBack={index > 0 ? back : null}
        onChange={null}
        // (Details: no line above its foot)
        noLine={current === "details"}
        // a cash Payment's Source heading, level with Payment's, while money moves
        sideName={current === "payment" && !credit && received > 0 ? t("steps.source") : null}
        missing={tried && !complete[current] ? missingOf(current) : null}
        // Details saves
        end={current === "details" ? <DetailsStage /> : <NextButton onClick={() => void next()} />}
      >
        {current === "cart" ? (
          <CartStage />
        ) : current === "customer" ? (
          <CustomerStage />
        ) : current === "payment" && !credit ? (
          // Payment, with Source beside it while money moves
          <PaymentWithSource
            idPrefix="sale-edit"
            payment={<PaymentStage />}
            source={received > 0 ? <SourceStage /> : null}
            sourceName={t("steps.source")}
          />
        ) : current === "payment" ? (
          <PaymentStage />
        ) : null}
      </StepCard>
    </EntryPage>
  );
}
