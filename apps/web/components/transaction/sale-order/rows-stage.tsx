"use client";

import { Plus } from "lucide-react";
import { AlertProduct, alertPacks, ChangeAlert } from "~/components/ui/change-alert";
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
      {askingRows.length > 0 && (
        <ChangeAlert
          heading={t("tooMany.title")}
          yes={{ label: t("tooMany.yes"), onClick: () => answerTooMany(true) }}
          no={{ label: t("tooMany.no"), onClick: () => answerTooMany(false) }}
        >
          {askingRows.map(({ key, quantity, free, ...names }) => (
            <AlertProduct
              key={key}
              names={names}
              rows={[
                { label: t("tooMany.ordered"), now: alertPacks(quantity) },
                { label: t("tooMany.available"), now: alertPacks(free) },
                { label: t("tooMany.difference"), now: alertPacks(quantity - free), total: true },
              ]}
            />
          ))}
        </ChangeAlert>
      )}
      {/* Next (or Edit's Save): a row that changed while the rows were typed in, one at a time. A product made inactive:
          Remove, its only answer, takes the row off and goes on. Edit, a row that went out (or came in) meanwhile, and
          a row whose stock changed: Yes opens the row with the new figures, No goes on */}
      {changeRow?.kind === "inactive" ? (
        <ChangeAlert
          heading={t("changed.inactive.title")}
          question={t("changed.inactive.body")}
          yes={{ label: t("changed.inactive.remove"), onClick: removeInactive }}
        >
          <AlertProduct names={changeRow.names} />
        </ChangeAlert>
      ) : changeRow ? (
        <ChangeAlert
          heading={t(changeRow.kind === "stock" ? "changed.stock.title" : sale ? "changed.dispatch.title" : "changed.receive.title")}
          question={
            changeRow.kind === "stock"
              ? t("changed.stock.ask")
              : t(sale ? "changed.dispatch.ask" : "changed.receive.ask", {
                  gone: (changeRow.was - changeRow.now).toLocaleString("en-IN"),
                  was: changeRow.was.toLocaleString("en-IN"),
                })
          }
          yes={{ label: t("changed.yes"), onClick: () => answerChange(false) }}
          no={{ label: t("changed.no"), onClick: () => answerChange(true) }}
        >
          <AlertProduct
            names={changeRow.names}
            rows={
              changeRow.kind === "stock"
                ? [
                    { label: t("tooMany.ordered"), now: alertPacks(changeRow.yours) },
                    { label: t("tooMany.available"), was: alertPacks(changeRow.was), now: alertPacks(changeRow.now) },
                    { label: t("tooMany.difference"), now: alertPacks(changeRow.yours - changeRow.now), total: true },
                  ]
                : [
                    {
                      label: t(sale ? "changed.dispatch.left" : "changed.receive.left"),
                      was: alertPacks(changeRow.was),
                      now: alertPacks(changeRow.now),
                    },
                    { label: t("changed.dispatch.quantity"), now: alertPacks(changeRow.yours) },
                  ]
            }
          />
        </ChangeAlert>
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
