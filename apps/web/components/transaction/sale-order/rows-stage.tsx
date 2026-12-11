"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";

import { ConfirmDialog } from "~/components/ui/confirm-dialog";
import { ADD_ON_IVORY } from "~/components/ui/page-styles";
import { rupees } from "~/lib/format";
import { cn } from "~/lib/utils";

import { CartStage } from "../shared/cart-stage";
import { FoldedRow } from "./folded-row";
import { OpenRow } from "./order-row";
import { useSaleOrder } from "./state";

// the Products stage, on the shared cart stage: the rows on the left (on a phone, first), one open at a time, + Product
// under them; on the right Items, and the Amount once every row has a price. A row ordered at more than what's free
// is asked about first (more than is free)
export function RowsStage() {
  const {
    t,
    catalog,
    rows,
    isOpen,
    addRow,
    askingRows,
    answerTooMany,
    total,
    itemsOnly,
    lossRow,
    answerLoss,
    askingOverlap,
    answerOverlap,
    changeRow,
    answerChange,
    removeInactive,
    sale,
  } = useSaleOrder();
  const ts = useTranslations("transactions.sale");
  if (catalog.empty)
    return <p className="py-6 text-center text-sm opacity-70">{t("noProducts")}</p>;
  return (
    <>
      {/* a row ordered at more than is free: asked before it goes on */}
      <ConfirmDialog
        open={askingRows.length > 0}
        mustAnswer
        tone="plain"
        sideBySide
        title={t("tooMany.title")}
        body={
          <span className="flex flex-col gap-3">
            {/* each row: the category, then the sub-category, brand (or Any brand) and pack size side by side; then Ordered, Available and
                Difference, a label-left / number-right line each */}
            {askingRows.map((r) => (
              <span
                key={r.key}
                className="flex flex-col gap-1 border-t border-chestnut/15 pt-3 first:border-t-0 first:pt-0"
              >
                <span className="truncate text-xs opacity-70">{r.category}</span>
                <span className="flex min-w-0 flex-wrap gap-x-3 font-semibold">
                  <span className="min-w-0 truncate">{r.sub}</span>
                  <span className="min-w-0 truncate">{r.brand || t("rows.anyBrand")}</span>
                  <span className="tabular shrink-0">{r.pack}</span>
                </span>
                {/* the breakup, set apart from the name; a line above Difference */}
                <span className="mt-2 flex flex-col gap-1">
                  {[
                    { label: t("tooMany.ordered"), n: r.quantity, line: false },
                    { label: t("tooMany.available"), n: r.free, line: false },
                    { label: t("tooMany.difference"), n: r.quantity - r.free, line: true },
                  ].map((x) => (
                    <span
                      key={x.label}
                      className={cn(
                        "tabular flex items-baseline justify-between gap-4",
                        x.line && "mt-0.5 border-t border-chestnut/15 pt-1.5",
                      )}
                    >
                      <span>{x.label}</span>
                      <b>{x.n.toLocaleString("en-IN")}</b>
                    </span>
                  ))}
                </span>
              </span>
            ))}
          </span>
        }
        confirmLabel={t("tooMany.yes")}
        cancelLabel={t("tooMany.no")}
        busy={false}
        onConfirm={() => answerTooMany(true)}
        onCancel={() => answerTooMany(false)}
      />
      {/* Next (or Edit's Save): a row whose stock or price changed while the rows were typed in, one at a time.
          Stock: laid out as "more than is in stock" (the product, then Ordered, Available with the old figure struck
          through and the new one beside it, Difference), then whether to change the quantity: Yes opens the row with
          the new figures, No goes on. Price: the row, what changed, Continue (keep the price) or Change */}
      {/* (Edit: a row that went out meanwhile, laid out the same: Left to dispatch with the old figure struck through
          and the new one beside it, and the row's quantity) */}
      {/* a product made inactive meanwhile: the row, and why it can't be ordered; Remove takes the row off and goes on,
          Go back opens it */}
      {changeRow?.kind === "inactive" ? (
        <ConfirmDialog
          open
          tone="plain"
          sideBySide
          mustAnswer
          title={t("changed.inactive.title")}
          body={
            <span className="flex flex-col gap-3">
              <RowName names={changeRow.names} />
              <span className="font-semibold">{t("changed.inactive.body")}</span>
            </span>
          }
          confirmLabel={t("changed.inactive.remove")}
          cancelLabel={t("changed.inactive.back")}
          busy={false}
          onConfirm={removeInactive}
          onCancel={() => answerChange(false)}
        />
      ) : changeRow?.kind === "dispatch" ? (
        <ConfirmDialog
          open
          tone="plain"
          sideBySide
          mustAnswer
          title={t(sale ? "changed.dispatch.title" : "changed.receive.title")}
          body={
            <span className="flex flex-col gap-3">
              <span className="flex flex-col gap-1">
                <span className="truncate text-xs opacity-70">{changeRow.names.category}</span>
                <span className="flex min-w-0 flex-wrap gap-x-3 font-semibold">
                  <span className="min-w-0 truncate">{changeRow.names.sub}</span>
                  <span className="min-w-0 truncate">
                    {changeRow.names.brand || t("rows.anyBrand")}
                  </span>
                  <span className="tabular shrink-0">{changeRow.names.pack}</span>
                </span>
                <span className="mt-2 flex flex-col gap-1">
                  <span className="tabular flex items-baseline justify-between gap-4">
                    <span>{t(sale ? "changed.dispatch.left" : "changed.receive.left")}</span>
                    <span className="flex items-baseline gap-2">
                      <s className="opacity-60">{changeRow.was.toLocaleString("en-IN")}</s>
                      <b>{changeRow.now.toLocaleString("en-IN")}</b>
                    </span>
                  </span>
                  <span className="tabular flex items-baseline justify-between gap-4">
                    <span>{t("changed.dispatch.quantity")}</span>
                    <b>{changeRow.yours.toLocaleString("en-IN")}</b>
                  </span>
                </span>
              </span>
              <span className="font-semibold">
                {t(sale ? "changed.dispatch.ask" : "changed.receive.ask", {
                  gone: (changeRow.was - changeRow.now).toLocaleString("en-IN"),
                  was: changeRow.was.toLocaleString("en-IN"),
                })}
              </span>
            </span>
          }
          confirmLabel={t("changed.yes")}
          cancelLabel={t("changed.no")}
          busy={false}
          onConfirm={() => answerChange(false)}
          onCancel={() => answerChange(true)}
        />
      ) : changeRow?.kind === "stock" ? (
        <ConfirmDialog
          open
          tone="plain"
          sideBySide
          mustAnswer
          title={t("changed.stock.title")}
          body={
            <span className="flex flex-col gap-3">
              <span className="flex flex-col gap-1">
                <span className="truncate text-xs opacity-70">{changeRow.names.category}</span>
                <span className="flex min-w-0 flex-wrap gap-x-3 font-semibold">
                  <span className="min-w-0 truncate">{changeRow.names.sub}</span>
                  <span className="min-w-0 truncate">
                    {changeRow.names.brand || t("rows.anyBrand")}
                  </span>
                  <span className="tabular shrink-0">{changeRow.names.pack}</span>
                </span>
                <span className="mt-2 flex flex-col gap-1">
                  <span className="tabular flex items-baseline justify-between gap-4">
                    <span>{t("tooMany.ordered")}</span>
                    <b>{changeRow.yours.toLocaleString("en-IN")}</b>
                  </span>
                  <span className="tabular flex items-baseline justify-between gap-4">
                    <span>{t("tooMany.available")}</span>
                    <span className="flex items-baseline gap-2">
                      <s className="opacity-60">{changeRow.was.toLocaleString("en-IN")}</s>
                      <b>{changeRow.now.toLocaleString("en-IN")}</b>
                    </span>
                  </span>
                  <span className="tabular mt-0.5 flex items-baseline justify-between gap-4 border-t border-chestnut/15 pt-1.5">
                    <span>{t("tooMany.difference")}</span>
                    <b>{(changeRow.yours - changeRow.now).toLocaleString("en-IN")}</b>
                  </span>
                </span>
              </span>
              <span className="font-semibold">{t("changed.stock.ask")}</span>
            </span>
          }
          confirmLabel={t("changed.yes")}
          cancelLabel={t("changed.no")}
          busy={false}
          onConfirm={() => answerChange(false)}
          onCancel={() => answerChange(true)}
        />
      ) : (
        <ConfirmDialog
          open={changeRow !== null}
          mustAnswer
          tone="plain"
          sideBySide
          title={t("changed.price.title")}
          body={
            changeRow && (
              <span className="flex flex-col gap-3">
                <RowName names={changeRow.names} />
                <span>
                  {t(sale ? "changed.price.body" : "changed.price.bodyPurchase", {
                    was: rupees(changeRow.was),
                    now: rupees(changeRow.now),
                  })}
                </span>
                <span className="font-semibold">
                  {t("changed.ask", { yours: rupees(changeRow.yours) })}
                </span>
              </span>
            )
          }
          confirmLabel={t("changed.continue")}
          cancelLabel={t("changed.change")}
          busy={false}
          onConfirm={() => answerChange(true)}
          onCancel={() => answerChange(false)}
        />
      )}
      {/* a pack size just picked that another row of the sub-category has, Any brand on one of them: asked whether
          to add it. Each other row: on the left its category and sub-category, under them its brand and pack size; on
          the right how many */}
      <ConfirmDialog
        open={askingOverlap !== null}
        mustAnswer
        tone="plain"
        sideBySide
        title={askingOverlap ? t("overlap.title", { name: askingOverlap.name }) : ""}
        body={
          askingOverlap && (
            <span className="flex flex-col gap-3">
              <span className="flex flex-col gap-3">
                {askingOverlap.rows.map((r) => (
                  <span
                    key={r.key}
                    className="flex items-center justify-between gap-4 border-t border-chestnut/15 pt-3 first:border-t-0 first:pt-0"
                  >
                    <RowName names={r} />
                    <b className="tabular shrink-0">× {r.quantity.toLocaleString("en-IN")}</b>
                  </span>
                ))}
              </span>
              <span className="font-semibold">{t("overlap.ask")}</span>
            </span>
          )
        }
        confirmLabel={t("overlap.yes")}
        cancelLabel={t("overlap.no")}
        busy={false}
        onConfirm={() => answerOverlap(true)}
        onCancel={() => answerOverlap(false)}
      />
      {/* a price below what a pack costs: asked as a sale's product details card asks (No on the left, Yes on the
          right) */}
      <ConfirmDialog
        open={lossRow !== null}
        mustAnswer
        tone="danger"
        title={ts("sellBelowTitle")}
        body={
          lossRow && (
            <>
              <p>
                {ts("sellBelowFact", { price: rupees(lossRow.price), cost: rupees(lossRow.cost) })}
              </p>
              <p className="mt-2 font-semibold text-chestnut">
                {ts("sellBelowAsk", {
                  loss: rupees(Math.round((lossRow.cost - lossRow.price) * 100) / 100),
                })}
              </p>
            </>
          )
        }
        confirmLabel={ts("yes")}
        cancelLabel={ts("no")}
        busy={false}
        onConfirm={() => answerLoss(true)}
        onCancel={() => answerLoss(false)}
      />
      <CartStage
        idPrefix="sale-order"
        flowOnPhone
        cards={rows.map((r, i) =>
          isOpen(r.key) ? (
            <OpenRow key={r.key} row={r} i={i} />
          ) : (
            <FoldedRow key={r.key} row={r} i={i} />
          ),
        )}
        count={rows.length}
        itemsTotal={itemsOnly ? null : total}
        itemsOnly
      >
        <button type="button" onClick={addRow} className={cn(ADD_ON_IVORY, "sm:w-full")}>
          <Plus className="size-4" aria-hidden /> {t("rows.add")}
        </button>
      </CartStage>
    </>
  );
}

// a row as a popup names it: the category, a line, the sub-category (small); under them the brand (with its name; Any
// brand when none) and the pack size
function RowName({
  names,
}: {
  names: { category: string; sub: string; brand: string; pack: string };
}) {
  const { t } = useSaleOrder();
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <span className="flex min-w-0 items-center gap-2 text-xs opacity-70">
        <span className="truncate">{names.category}</span>
        <span className="h-3 border-l border-chestnut/40" aria-hidden />
        <span className="truncate">{names.sub}</span>
      </span>
      <span className="flex min-w-0 flex-wrap gap-x-3 font-semibold">
        <span className="min-w-0 truncate">{names.brand || t("rows.anyBrand")}</span>
        <span className="tabular shrink-0">{names.pack}</span>
      </span>
    </span>
  );
}
