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
import { isNewName } from "~/providers/categories";
import { RowAddPopups } from "./add-popups";
import { DRAFT, isNewBrand, packKeyLabel, withPicked } from "./catalog";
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
    sale,
    unpriced,
    anyBrand,
    namesOf,
    currents,
    figures,
    problems,
    tried,
    rowTried,
    adding,
    startAdd,
    startEdit,
    brandNeeded,
    isNew,
  } = useSaleOrder();
  // a purchase order: each dropdown ends with a + row, a product added there kept on the order until it's saved
  // (once one is added on the row, its dropdown has no + any more: the one added is the row's)
  const added = {
    category: row.categoryId !== null && isNewName(row.categoryId),
    sub: row.subCategoryId !== null && isNewName(row.subCategoryId),
    brand: isNewBrand(row.groupKey) || !!row.groupKey?.startsWith(DRAFT),
    pack: isNew(i),
  };
  // the one added on the row, in its dropdown: a pen on its line, its name popup again to change it
  const withEdit = <O extends { id: string | null; name: string }>(
    list: O[],
    level: "category" | "sub" | "brand" | "pack",
    id: string | null,
  ) =>
    added[level]
      ? list.map((o) =>
          o.id === id
            ? { ...o, onEdit: () => startEdit(row.key, level), editLabel: t("rows.edit") }
            : o,
        )
      : list;
  const add = (level: "category" | "sub" | "brand" | "pack", label: string) =>
    sale || added[level] ? {} : { addLabel: label, onAdd: () => startAdd(row.key, level) };
  const c = currents[i];
  const shown = tried || rowTried === row.key;
  const bad = problems[i]!;
  const subs = catalog.subCategories(row.categoryId);
  const brands = catalog.brands(row.subCategoryId);
  const packs = catalog.packs(row);
  // a pick opens the next dropdown that's still to fill (one filled in by itself is passed over; Brand counts as to fill
  // unless a lone brand was picked by itself), once the row shows the pick
  // + Pack size tapped with no brand picked: Brand red, "Please select the brand." under it (gone once one is)
  const [brandFirstRaw, setBrandFirst] = useState(false);
  const brandFirst = brandFirstRaw && row.groupKey === null;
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
              options={withEdit(
                withPicked(
                  catalog.categories,
                  row.categoryId,
                  catalog.categoryName(row.categoryId),
                ),
                "category",
                row.categoryId,
              )}
              picked={row.categoryId}
              onPick={(id) => picked("category", { categoryId: id })}
              {...add("category", t("category"))}
              invalid={shown && bad.category}
              inFlow
              matchWidth
            />
            {shown && bad.category && (
              <FieldMessage className="mt-0">{t("rows.categoryMissing")}</FieldMessage>
            )}
          </div>
          {row.categoryId && (
            <>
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
                  options={withEdit(
                    withPicked(
                      subs,
                      row.subCategoryId,
                      catalog.subCategoryName(row.categoryId, row.subCategoryId),
                    ),
                    "sub",
                    row.subCategoryId,
                  )}
                  picked={row.subCategoryId}
                  onPick={(id) => picked("subCategory", { subCategoryId: id })}
                  {...add("sub", t("subCategory"))}
                  invalid={shown && bad.subCategory}
                  openSignal={signals.subCategory}
                  inFlow
                  matchWidth
                />
                {shown && bad.subCategory && (
                  <FieldMessage className="mt-0">{t("rows.subMissing")}</FieldMessage>
                )}
              </div>
            </>
          )}
          {row.subCategoryId && (
            <>
              <div className={fieldRow}>
                <span className="flex-wrap gap-x-1">
                  {/* optional (none is any brand), but needed under a category or sub-category added on the order: no
                      brand there yet */}
                  {t("rows.brand")}
                  {brandNeeded(row) ? (
                    <RequiredMark />
                  ) : (
                    <span className="text-xs opacity-70">({t("optional")})</span>
                  )}
                </span>
                <PickMenu<string | null>
                  label={t("rows.brand")}
                  // (a sub-category added on the row has no Any brand: Select until a brand is added)
                  current={
                    catalog.brandName(row.subCategoryId, row.groupKey) ||
                    t(brandNeeded(row) ? "rows.pick" : "rows.anyBrand")
                  }
                  // (a sub-category added on the order has no brand yet to stand in for: no Any brand)
                  options={withEdit(
                    withPicked(
                      [
                        ...(brandNeeded(row) ? [] : [{ id: null, name: t("rows.anyBrand") }]),
                        ...brands,
                      ],
                      row.groupKey,
                      catalog.brandName(row.subCategoryId, row.groupKey),
                    ),
                    "brand",
                    row.groupKey,
                  )}
                  picked={row.groupKey}
                  onPick={(id) => picked("brand", { groupKey: id })}
                  {...add("brand", t("rows.brand"))}
                  openSignal={signals.brand}
                  invalid={(shown && bad.brand) || brandFirst}
                  inFlow
                  matchWidth
                />
                {(brandFirst || (shown && bad.brand)) && (
                  <FieldMessage className="mt-0">{t("rows.brandFirst")}</FieldMessage>
                )}
              </div>
              {/* pack size: under a category or sub-category added on the order, once its brand is added */}
              {(!brandNeeded(row) || row.groupKey !== null) && (
                <>
                  <div className={fieldRow}>
                    <span>
                      {t("rows.pack")}
                      <RequiredMark />
                    </span>
                    <PickMenu<string | null>
                      label={t("rows.pack")}
                      current={row.pack ? packKeyLabel(row.pack) : t("rows.pick")}
                      options={withEdit(packs, "pack", row.pack)}
                      picked={row.pack}
                      onPick={(id) => picked("pack", { pack: id })}
                      // (a new pack size needs its brand: tapped before one is picked, Brand goes red with a line under it)
                      // (once one is added on the row: no + any more, the pen on its line instead)
                      {...(sale || added.pack
                        ? {}
                        : {
                            addLabel: t("rows.pack"),
                            onAdd: () =>
                              row.groupKey ? startAdd(row.key, "pack") : setBrandFirst(true),
                          })}
                      invalid={shown && bad.pack}
                      openSignal={signals.pack}
                      inFlow
                      matchWidth
                    />
                    {shown && bad.pack && (
                      <FieldMessage className="mt-0">{t("rows.packMissing")}</FieldMessage>
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </>
      )}
      {/* a + row tapped: Add product's popups, from that level on */}
      {adding?.key === row.key && <RowAddPopups />}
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
                        {/* (a purchase order's: what we pay, so it isn't read as the selling price) */}
                        {t(sale ? "priceGst" : "purchasePriceGst")}{" "}
                        <span className="text-xs opacity-70">({t("optional")})</span>
                      </span>
                    ),
                    // (a purchase order's before the first purchase: none known)
                    current: c.low === null ? "–" : rupees(c.low),
                    input: (
                      <MoneyBox
                        value={row.priceGst}
                        maxDigits={7}
                        onChange={(v) => setPrice(row.key, v)}
                        label={`${t(sale ? "priceGst" : "purchasePriceGst")}: ${name}`}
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
                  {shown && bad.quantity && (
                    <FieldMessage className="mt-0">{t("rows.quantityMissing")}</FieldMessage>
                  )}
                  {/* Edit: a sale sent some of this row out while it was typed in */}
                  {justGone(row) && (
                    <FieldMessage tone="warning" className="mt-0">
                      {t(sale ? "edit.justDispatched" : "edit.justReceived", {
                        gone: justGone(row)!.gone.toLocaleString("en-IN"),
                        left: justGone(row)!.left.toLocaleString("en-IN"),
                      })}
                    </FieldMessage>
                  )}
                  {/* a sale order: more than is free may be ordered, with how much is short */}
                  {sale && (Number(row.quantity) || 0) > c.free && (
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
