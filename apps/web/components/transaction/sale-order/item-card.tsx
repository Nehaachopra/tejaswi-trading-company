"use client";

import { ChevronUp, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { FieldMessage } from "~/components/ui/field-message";
import { ICON_BUTTON } from "~/components/ui/page-styles";
import { RequiredMark } from "~/components/ui/required-mark";
import { cn } from "~/lib/utils";

import { PickMenu } from "../../stock/pick-menu";
import { FiguresTable } from "../shared/figures-table";
import { fieldRow } from "../shared/form-basics";
import { QuantityBox } from "../shared/pack-parts";
import { RowAddPopups } from "./add-popups";
import { packKeyLabel } from "./catalog";
import { type OrderRow, useSaleOrder } from "./state";

// an order's item, open: Category, Sub-category and Pack size, each appearing (and opening) once the one above is
// picked; then Available (every brand together) and Quantity, with the cursor in it. No brand and no price: both are
// settled when it's sold, or when the goods come. Then the bin, and the arrow that folds it. A purchase order's
// dropdowns end with a + row, for an item not stocked yet
export function ItemCard({ row, i }: { row: OrderRow; i: number }) {
  const {
    t,
    catalog,
    choicesFor,
    pick,
    setQuantity,
    currents,
    problems,
    tried,
    rowTried,
    removeRow,
    foldRow,
    namesOf,
    sale,
    adding,
    startAdd,
    startEdit,
    removeAdded,
    isOwn,
  } = useSaleOrder();
  const { fixed } = row;
  const shown = tried || rowTried.includes(row.key);
  const bad = problems[i]!;
  const left = choicesFor(i);
  const current = currents[i];
  const names = namesOf(row);

  // a pick opens the next dropdown that's still to fill (a lone one is filled in by itself); once the pack size is there,
  // the cursor goes to the quantity
  const [signals, setSignals] = useState({ subCategory: 0, pack: 0 });
  const [typeNow, setTypeNow] = useState(false);
  const justPicked = useRef(false);
  function picked(patch: Parameters<typeof pick>[1]) {
    justPicked.current = true;
    setTypeNow(true);
    pick(row.key, patch);
  }
  useEffect(() => {
    if (!justPicked.current) return;
    justPicked.current = false;
    const next = row.subCategoryId === null ? "subCategory" : row.pack === null ? "pack" : null;
    if (next) setSignals((s) => ({ ...s, [next]: s[next] + 1 }));
  }, [row]);

  // a purchase order's dropdown: its + row, or once one is added on this row, that one with a pen (its popup again, to
  // change it) and a bin (taken off the row, its + back) on its line
  type Level = "category" | "sub" | "pack";
  const adds = (level: Level, label: string, id: string | null, name: string, options: { id: string; name: string }[]) => {
    if (sale) return { options };
    // (a name with no pack size yet isn't among the choices: put there, so it shows picked)
    const all = id !== null && !options.some((o) => o.id === id) ? [...options, { id, name }] : options;
    if (!isOwn(row, level)) return { options: all, addLabel: label, onAdd: () => startAdd(row.key, level) };
    return {
      options: all.map((o) =>
        o.id === id
          ? {
              ...o,
              onEdit: () => startEdit(row.key, level),
              editLabel: t("rows.edit"),
              onDelete: () => removeAdded(row.key, level),
              deleteLabel: t("rows.deleteAdded"),
            }
          : o,
      ),
    };
  };

  // the three picks, each once the one above is there
  const fields = [
    {
      key: "category" as const,
      label: t("category"),
      current: names.category,
      ...adds("category", t("category"), row.categoryId, catalog.categoryName(row.categoryId), left.categories),
      picked: row.categoryId,
      onPick: (id: string | null) => picked({ categoryId: id }),
      signal: undefined,
      missing: t("rows.categoryMissing"),
    },
    {
      key: "subCategory" as const,
      label: t("subCategory"),
      current: names.sub,
      ...adds(
        "sub",
        t("subCategory"),
        row.subCategoryId,
        catalog.subCategoryName(row.categoryId, row.subCategoryId),
        left.subCategories(row.categoryId),
      ),
      picked: row.subCategoryId,
      onPick: (id: string | null) => picked({ subCategoryId: id }),
      signal: signals.subCategory,
      missing: t("rows.subMissing"),
    },
    {
      key: "pack" as const,
      label: t("rows.pack"),
      current: row.pack ? packKeyLabel(row.pack) : "",
      ...adds("pack", t("rows.pack"), row.pack, row.pack ? packKeyLabel(row.pack) : "", left.packs(row)),
      picked: row.pack,
      onPick: (id: string | null) => picked({ pack: id }),
      signal: signals.pack,
      missing: t("rows.packMissing"),
    },
  ].slice(0, row.subCategoryId ? 3 : row.categoryId ? 2 : 1);

  return (
    // (data-row: Go back scrolls to it; scroll-mt keeps its top clear of the header)
    <div
      data-row={row.key}
      className="flex scroll-mt-28 flex-col gap-3 rounded-control p-3 shadow-[0_0_5px_0] shadow-chestnut/25"
    >
      {/* already on the order (Edit): its picks as plain text (a brand only on an older order that named one) */}
      {fixed
        ? [
            { label: t("category"), value: names.category },
            { label: t("subCategory"), value: names.sub },
            ...(names.brand ? [{ label: t("rows.brand"), value: names.brand }] : []),
            { label: t("rows.pack"), value: names.pack },
          ].map((f) => <PlainRow key={f.label} label={f.label} value={f.value} />)
        : fields.map((f) => (
            <div key={f.key} className={fieldRow}>
              <span>
                {f.label}
                <RequiredMark />
              </span>
              <PickMenu<string | null>
                label={f.label}
                current={f.current || t("rows.pick")}
                options={f.options}
                {...("onAdd" in f ? { addLabel: f.addLabel, onAdd: f.onAdd } : {})}
                picked={f.picked}
                onPick={f.onPick}
                invalid={shown && bad[f.key]}
                openSignal={f.signal}
                inFlow
                matchWidth
              />
              {shown && bad[f.key] && <FieldMessage className="mt-0">{f.missing}</FieldMessage>}
            </div>
          ))}

      {/* a + row or a pen tapped: its popup */}
      {adding?.key === row.key && <RowAddPopups />}

      {/* the quantity, as a sale's product details card (another pack size: the cursor in the box again) */}
      {current && (
        <FiguresTable
          key={`${row.subCategoryId}|${row.pack}`}
          headings={{ basis: "", current: t("tooMany.available"), new: t("quantity") }}
          rows={[
            {
              key: "quantity",
              label: t("quantity"),
              current: current.free.toLocaleString("en-IN"),
              input: (
                <div className="flex w-full min-w-0 flex-col gap-1">
                  {/* (more than is available may be ordered: asked at + Product and Next) */}
                  <QuantityBox
                    autoFocus={typeNow}
                    value={row.quantity}
                    max={99_999}
                    label={`${t("quantity")}: ${names.sub} ${names.pack}`}
                    invalid={shown && bad.quantity}
                    onChange={(v) => setQuantity(row.key, v)}
                  />
                  {shown && bad.quantity && (
                    <FieldMessage className="mt-0">{t("rows.quantityMissing")}</FieldMessage>
                  )}
                </div>
              ),
            },
          ]}
        />
      )}

      {/* on the right, the bin and the up arrow that folds the item */}
      <div className="flex items-center justify-end gap-1 border-t border-chestnut/15 pt-2">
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
      </div>
    </div>
  );
}

// a label on the left, its value as plain text on the right
function PlainRow({ label, value }: { label: string; value: string }) {
  return (
    <div className={fieldRow}>
      <span>{label}</span>
      <span className="tabular flex min-h-11 min-w-0 items-center justify-end break-words text-right text-base">
        {value}
      </span>
    </div>
  );
}
