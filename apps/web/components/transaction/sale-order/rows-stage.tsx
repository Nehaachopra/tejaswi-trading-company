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
// under them; on the right Items, and the Amount once every row has a price. A row ordered at more than twice what's free
// is asked about first
export function RowsStage() {
  const {
    t,
    catalog,
    rows,
    openKey,
    addRow,
    askingRows,
    answerTooMany,
    total,
    itemsOnly,
    lossRow,
    answerLoss,
  } = useSaleOrder();
  const ts = useTranslations("transactions.sale");
  if (catalog.empty)
    return <p className="py-6 text-center text-sm opacity-70">{t("noProducts")}</p>;
  return (
    <>
      {/* a row ordered at more than twice what's free: asked before it goes on */}
      <ConfirmDialog
        open={askingRows.length > 0}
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
                <span className="truncate text-xs opacity-70">{r.category}</span>
                <span className="flex min-w-0 flex-wrap gap-x-3 font-semibold">
                  <span className="min-w-0 truncate">{r.sub}</span>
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
      {/* a price below what a pack costs: asked as a sale's product details card asks (No on the left, Yes on the
          right) */}
      <ConfirmDialog
        open={lossRow !== null}
        tone="danger"
        title={ts("sellBelowTitle")}
        body={
          lossRow && (
            <>
              <p>{ts("sellBelowFact", { price: rupees(lossRow.price), cost: rupees(lossRow.cost) })}</p>
              <p className="mt-2 font-semibold text-chestnut">
                {ts("sellBelowAsk", { loss: rupees(Math.round((lossRow.cost - lossRow.price) * 100) / 100) })}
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
          r.key === openKey ? (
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
