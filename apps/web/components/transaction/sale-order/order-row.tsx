"use client";

import { ChevronUp, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { FieldMessage } from "~/components/ui/field-message";
import { ICON_BUTTON } from "~/components/ui/page-styles";
import { RequiredMark } from "~/components/ui/required-mark";
import { rupees } from "~/lib/format";
import { cn } from "~/lib/utils";

import { PickMenu } from "../../stock/pick-menu";
import { QuantityBox } from "../order/new/quantity-box";
import { FiguresTable, MoneyBox } from "../shared/figures-table";
import { fieldRow } from "../shared/form-basics";
import { packKeyLabel } from "./catalog";
import { type OrderRow, useSaleOrder } from "./state";

// the picks in order, each one's next: what opens by itself once it's picked
type Field = "category" | "subCategory" | "brand" | "pack";
const AFTER: Record<Field, Field | null> = {
  category: "subCategory",
  subCategory: "brand",
  brand: "pack",
  pack: null,
};

// the open row: Category, Sub-category, Brand (optional: none is any brand) and Pack size, each label left and dropdown
// right, each appearing once the one above is picked, and opening by itself then (past any filled in by itself); then Basis | Current | New for the price with GST (Current: the
// brand's price, or lowest to highest across brands) and the quantity (Current: how many are free, the brand's or every
// brand's together; more may be ordered, with a warning of how many are short); then the bin and the row's total
export function OpenRow({ row, i }: { row: OrderRow; i: number }) {
  const {
    t,
    catalog,
    pick,
    setPrice,
    setQuantity,
    removeRow,
    foldRow,
    justGone,
    unpriced,
    anyBrand,
    namesOf,
    currents,
    figures,
    problems,
    tried,
    rowTried,
  } = useSaleOrder();
  const c = currents[i];
  const shown = tried || rowTried === row.key;
  const bad = problems[i]!;
  const subs = catalog.subCategories(row.categoryId);
  const brands = catalog.brands(row.subCategoryId);
  const packs = catalog.packs(row);
  // a pick opens the next dropdown that's still to fill (one filled in by itself is passed over; Brand counts as to fill
  // unless a lone brand was picked by itself), once the row shows the pick
  const [signals, setSignals] = useState<Record<Field, number>>({
    category: 0,
    subCategory: 0,
    brand: 0,
    pack: 0,
  });
  const last = useRef<Field | null>(null);
  function picked(field: Field, patch: Parameters<typeof pick>[1]) {
    last.current = field;
    pick(row.key, patch);
  }
  useEffect(() => {
    const from = last.current;
    if (!from) return;
    last.current = null;
    const empty: Record<Field, boolean> = {
      category: row.categoryId === null,
      subCategory: row.subCategoryId === null,
      brand: row.groupKey === null,
      pack: row.pack === null,
    };
    let next = AFTER[from];
    while (next && !empty[next]) next = AFTER[next];
    if (next) setSignals((s) => ({ ...s, [next]: s[next] + 1 }));
  }, [row]);
  const names = namesOf(row);
  const name = `${names.sub} ${names.pack}`.trim();

  return (
    <div className="flex flex-col gap-3 rounded-control p-3 shadow-[0_0_5px_0] shadow-chestnut/25">
      {/* a row already on the order (Edit): its picks as plain text, fixed; a new row: the picks, each under the last
          once that one is picked */}
      {row.fixed ? (
        <FixedPicks names={row.fixed.names} />
      ) : (
        <>
          <div className={fieldRow}>
            <span>
              {t("category")}
              <RequiredMark />
            </span>
            <PickMenu<string | null>
              label={t("category")}
              current={catalog.categoryName(row.categoryId) || t("rows.pick")}
              options={catalog.categories}
              picked={row.categoryId}
              onPick={(id) => picked("category", { categoryId: id })}
              invalid={shown && bad.category}
              inFlow
              matchWidth
            />
          </div>
          {row.categoryId && (
            <div className={fieldRow}>
              <span>
                {t("subCategory")}
                <RequiredMark />
              </span>
              <PickMenu<string | null>
                label={t("subCategory")}
                current={
                  catalog.subCategoryName(row.categoryId, row.subCategoryId) || t("rows.pick")
                }
                options={subs}
                picked={row.subCategoryId}
                onPick={(id) => picked("subCategory", { subCategoryId: id })}
                invalid={shown && bad.subCategory}
                openSignal={signals.subCategory}
                inFlow
                matchWidth
              />
            </div>
          )}
          {row.subCategoryId && (
            <>
              <div className={fieldRow}>
                <span className="flex-wrap gap-x-1">
                  {t("rows.brand")} <span className="text-xs opacity-70">({t("optional")})</span>
                </span>
                <PickMenu<string | null>
                  label={t("rows.brand")}
                  current={catalog.brandName(row.subCategoryId, row.groupKey) || t("rows.anyBrand")}
                  options={[{ id: null, name: t("rows.anyBrand") }, ...brands]}
                  picked={row.groupKey}
                  onPick={(id) => picked("brand", { groupKey: id })}
                  openSignal={signals.brand}
                  inFlow
                  matchWidth
                />
              </div>
              <div className={fieldRow}>
                <span>
                  {t("rows.pack")}
                  <RequiredMark />
                </span>
                <PickMenu<string | null>
                  label={t("rows.pack")}
                  current={row.pack ? packKeyLabel(row.pack) : t("rows.pick")}
                  options={packs}
                  picked={row.pack}
                  onPick={(id) => picked("pack", { pack: id })}
                  invalid={shown && bad.pack}
                  openSignal={signals.pack}
                  inFlow
                  matchWidth
                />
              </div>
            </>
          )}
        </>
      )}
      {/* the price and quantity, once the pack size is picked */}
      {c && (
        <FiguresTable
          headings={{ basis: t("basis"), current: t("current"), new: t("new") }}
          rows={[
            // the price only for a brand (brands differ in price): a row of any brand is settled when it's sold
            ...(anyBrand(row)
              ? []
              : [
                  {
                    key: "price",
                    // optional: a row without a price is settled when it's sold
                    label: (
                      <span className="flex flex-wrap gap-x-1">
                        {t("priceGst")}{" "}
                        <span className="text-xs opacity-70">({t("optional")})</span>
                      </span>
                    ),
                    current: rupees(c.low),
                    input: (
                      <MoneyBox
                        value={row.priceGst}
                        maxDigits={7}
                        onChange={(v) => setPrice(row.key, v)}
                        label={`${t("priceGst")}: ${name}`}
                      />
                    ),
                  },
                ]),
            {
              key: "quantity",
              label: (
                <span>
                  {t("quantity")}
                  <RequiredMark />
                </span>
              ),
              current: c.free.toLocaleString("en-IN"),
              input: (
                <div className="flex w-full min-w-0 flex-col gap-1">
                  <QuantityBox
                    value={row.quantity}
                    onChange={(v) => setQuantity(row.key, v)}
                    name={name}
                    invalid={shown && bad.quantity}
                  />
                  {/* Edit: a sale sent some of this row out while it was typed in */}
                  {justGone(row) && (
                    <FieldMessage tone="warning" className="mt-0">
                      {t("edit.justDispatched", {
                        gone: justGone(row)!.gone.toLocaleString("en-IN"),
                        left: justGone(row)!.left.toLocaleString("en-IN"),
                      })}
                    </FieldMessage>
                  )}
                  {/* more than is free may be ordered: how much is short */}
                  {(Number(row.quantity) || 0) > c.free && (
                    <FieldMessage tone="warning" className="mt-0">
                      {t("shortNow", {
                        free: c.free.toLocaleString("en-IN"),
                        short: ((Number(row.quantity) || 0) - c.free).toLocaleString("en-IN"),
                      })}
                    </FieldMessage>
                  )}
                </div>
              ),
            },
          ]}
        />
      )}

      {/* what's wrong with the row beyond a field: brands that differ in GST, the same pack size twice */}
      {shown && bad.gst && <FieldMessage className="mt-0">{t("rows.gstDiffers")}</FieldMessage>}
      {shown && bad.twice && <FieldMessage className="mt-0">{t("rows.twice")}</FieldMessage>}

      {/* Total, label left and the row's total right; under it, on the right, the bin and the up arrow that folds
          the row */}
      <div className="flex flex-col items-end gap-1 border-t border-chestnut/15 pt-2">
        <span className="flex w-full items-baseline justify-between gap-3">
          <span className="text-sm">{t("rows.total")}</span>
          <span className="tabular font-heading text-xl font-bold">
            {unpriced(row) ? "–" : rupees(figures[i]!.total / 100)}
          </span>
        </span>
        <span className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => removeRow(row.key)}
            aria-label={t("rows.remove")}
            title={t("rows.remove")}
            className={cn(ICON_BUTTON, "size-9 text-danger")}
          >
            <Trash2 className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => foldRow(row.key)}
            aria-label={t("rows.fold")}
            title={t("rows.fold")}
            className={cn(ICON_BUTTON, "size-9")}
          >
            <ChevronUp className="size-5" aria-hidden />
          </button>
        </span>
      </div>
    </div>
  );
}

// a row already on the order: Category, Sub-category, Brand (Any brand when none) and Pack size, label left, the value
// as plain text right
function FixedPicks({
  names,
}: {
  names: { category: string; sub: string; brand: string; pack: string };
}) {
  const { t } = useSaleOrder();
  return (
    <>
      {[
        { key: "category", label: t("category"), value: names.category },
        { key: "sub", label: t("subCategory"), value: names.sub },
        { key: "brand", label: t("rows.brand"), value: names.brand || t("rows.anyBrand") },
        { key: "pack", label: t("rows.pack"), value: names.pack },
      ].map((f) => (
        <div key={f.key} className={fieldRow}>
          <span>{f.label}</span>
          <span className="flex min-h-11 min-w-0 items-center justify-end break-words text-right text-base">
            {f.value}
          </span>
        </div>
      ))}
    </>
  );
}
