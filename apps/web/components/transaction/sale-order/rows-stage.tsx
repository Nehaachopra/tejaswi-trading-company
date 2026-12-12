"use client";

import { Plus } from "lucide-react";
import { ConfirmDialog } from "~/components/ui/confirm-dialog";
import { ADD_ON_IVORY } from "~/components/ui/page-styles";
import { cn } from "~/lib/utils";

import { FoldedRow } from "./folded-row";
import { ItemCard } from "./item-card";
import { useSaleOrder } from "./state";

// the Products stage: an item a card (its sub-category, pack size and quantity), across the stage, with + Product under
// them; how many items shows on Next. A row ordered at more than what's free is asked about first (a sale order's)
export function RowsStage() {
  const {
    t,
    catalog,
    rows,
    isOpen,
    addRow,
    askingRows,
    answerTooMany,
    changeRow,
    answerChange,
    removeInactive,
    sale,
  } = useSaleOrder();
  if (catalog.empty)
    return <p className="py-6 text-center text-sm opacity-70">{t("noProducts")}</p>;
  // + Product, under the rows
  const add = (
    <button type="button" onClick={addRow} className={cn(ADD_ON_IVORY, "sm:w-full")}>
      <Plus className="size-4" aria-hidden /> {t("rows.add")}
    </button>
  );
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
            {/* each row: the category, then the sub-category and pack size side by side; then Ordered, Available and
                Difference, a label-left / number-right line each */}
            {askingRows.map((r) => (
              <span
                key={r.key}
                className="flex flex-col gap-1 border-t border-chestnut/15 pt-3 first:border-t-0 first:pt-0"
              >
                <ItemName names={r} />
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
      {/* Next (or Edit's Save): a row whose stock changed while the rows were typed in, one at a time.
          Stock: laid out as "more than is in stock" (the product, then Ordered, Available with the old figure struck
          through and the new one beside it, Difference), then whether to change the quantity: Yes opens the row with
          the new figures, No goes on */}
      {/* (Edit: a row that went out meanwhile, laid out the same: Left to dispatch with the old figure struck through
          and the new one beside it, and the row's quantity) */}
      {/* a product made inactive meanwhile: the row, and why it can't be ordered; Remove, its only answer, takes
          the row off and goes on */}
      {changeRow?.kind === "inactive" ? (
        <ConfirmDialog
          open
          tone="plain"
          sideBySide
          mustAnswer
          title={t("changed.inactive.title")}
          body={
            <span className="flex flex-col gap-3">
              <ItemName names={changeRow.names} />
              <span className="font-semibold">{t("changed.inactive.body")}</span>
            </span>
          }
          confirmLabel={t("changed.inactive.remove")}
          cancelLabel={null}
          busy={false}
          onConfirm={removeInactive}
          onCancel={() => {}}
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
                <ItemName names={changeRow.names} />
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
      ) : changeRow ? (
        <ConfirmDialog
          open
          tone="plain"
          sideBySide
          mustAnswer
          title={t("changed.stock.title")}
          body={
            <span className="flex flex-col gap-3">
              <span className="flex flex-col gap-1">
                <ItemName names={changeRow.names} />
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
      ) : null}
      <div className="flex min-w-0 flex-col gap-3">
        {/* two to a row where each still has room (a desktop), else one; a card keeps its own height */}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20.5rem),1fr))] items-start gap-3">
          {rows.map((r, i) =>
            isOpen(r.key) ? (
              <ItemCard key={r.key} row={r} i={i} />
            ) : (
              <FoldedRow key={r.key} row={r} i={i} />
            ),
          )}
        </div>
        {add}
      </div>
    </>
  );
}

// a row as the popups name it: the category (small), then the sub-category and pack size side by side (and the brand, on
// an older order's row that named one)
export function ItemName({
  names,
}: {
  names: { category: string; sub: string; brand: string; pack: string };
}) {
  return (
    <span className="flex min-w-0 flex-col gap-1">
      <span className="truncate text-xs opacity-70">{names.category}</span>
      <span className="flex min-w-0 flex-wrap gap-x-3 font-semibold">
        <span className="min-w-0 truncate">{names.sub}</span>
        {names.brand && <span className="min-w-0 truncate">{names.brand}</span>}
        <span className="tabular shrink-0">{names.pack}</span>
      </span>
    </span>
  );
}
