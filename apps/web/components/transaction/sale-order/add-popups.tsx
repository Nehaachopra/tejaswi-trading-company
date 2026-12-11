"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { SubmitButton, fieldClass } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { NumberInput } from "~/components/ui/number-input";
import { RequiredMark } from "~/components/ui/required-mark";
import { Sheet } from "~/components/ui/sheet";
import { packLabel } from "~/lib/format";
import { cn } from "~/lib/utils";
import { isNewName, newNameId, useCategories } from "~/providers/categories";

import { BrandPopup } from "../../product/products/brand-field";
import { NamePopup } from "../../product/products/category-fields";
import { GstPicker } from "../../product/products/gst-picker";
import { categoryUnits, CODES, type Code, percent, wholeAbove0 } from "../../product/products/pack-draft";
import { PackCountInput } from "../../product/products/pack-count-input";
import { type ProductGroup, productTitle } from "../../product/products/product-tile";
import { PickMenu } from "../../stock/pick-menu";
import { fieldRow, pickRow } from "../shared/form-basics";
import { NEW_BRAND } from "./catalog";
import { useSaleOrder } from "./state";

// a purchase order row's + Category / + Sub-category / + Brand / + Pack size: the same popups as Add product's (a name
// each; the pack size with its unit, how many in a pack and GST %). A name's Add picks it on the row; nothing is saved:
// the pack size's Add keeps the product on the row, made when the order is saved
export function RowAddPopups() {
  const t = useTranslations("products.items");
  const tt = useTranslations("orders.rows");
  const { adding, addPicked, closeAdd, keepDraft, allProducts, catalog, rows, renameAdded, currents, draftOf, changeDraftPack } = useSaleOrder();
  const categories = useCategories(true, adding !== null);
  if (!adding) return null;
  const { step, draft, edit = false } = adding;
  // the row's pen: the name added there, changed; its category and sub-category are the row's
  const row = rows.find((r) => r.key === adding.key);
  const categoryId = edit ? (row?.categoryId ?? null) : (draft.categoryId ?? null);
  const subCategoryId = edit ? (row?.subCategoryId ?? null) : (draft.subCategoryId ?? null);
  const initial = !edit || !row
    ? ""
    : step === "category"
      ? catalog.categoryName(row.categoryId)
      : step === "sub"
        ? catalog.subCategoryName(row.categoryId, row.subCategoryId)
        : catalog.brandName(row.subCategoryId, row.groupKey);
  const save = edit ? tt("save") : undefined;
  // the pen on a pack size added: the product kept on the order, and every product but it (it's no duplicate of itself,
  // nor does it fix its own unit)
  const kept = edit && step === "pack" ? draftOf(currents[rows.findIndex((r) => r.key === adding.key)]?.productId ?? null) : null;
  const others = kept
    ? allProducts.map((g) => ({ ...g, packs: g.packs.filter((p) => p.productId !== kept.productId) })).filter((g) => g.packs.length > 0)
    : allProducts;
  // one already there, Use it: picked on the row instead (the popup closes; the row goes on from there)
  const pickExisting = addPicked;
  // the brands that can go on the order in the sub-category: one already there with the name typed (without a name of
  // its own first)
  const brandGroups = catalog
    .brands(subCategoryId)
    .map((b) => allProducts.find((g) => g.key === b.id)!)
    .filter(Boolean)
    .sort((a, b) => Number(a.name !== null) - Number(b.name !== null));

  // names already taken: an active category's; an active sub-category's in its (saved) category
  const active = (categories.categories ?? []).filter((c) => c.isActive);
  const category = categoryId && !isNewName(categoryId) ? active.find((c) => c.id === categoryId) : undefined;

  return (
    <>
      <NamePopup
        open={step === "category"}
        title={t(edit ? "form.editCategory" : "form.newCategory")}
        errors="categories"
        initial={initial}
        submitLabel={save}
        choices={active.map((c) => ({ id: c.id, match: c.name, name: c.name }))}
        onUse={(id) => pickExisting({ categoryId: id })}
        onClose={closeAdd}
        onAdd={(name) => (edit ? renameAdded(name) : addPicked({ categoryId: newNameId(name) }))}
      />
      <NamePopup
        open={step === "sub"}
        title={t(edit ? "form.editSubCategory" : "form.newSubCategory")}
        errors="subCategories"
        initial={initial}
        submitLabel={save}
        choices={(category?.subCategories ?? []).filter((s) => s.isActive).map((s) => ({ id: s.id, match: s.name, name: s.name }))}
        onUse={(id) => pickExisting({ subCategoryId: id })}
        onClose={closeAdd}
        onAdd={(name) => (edit ? renameAdded(name) : addPicked({ subCategoryId: newNameId(name) }))}
      />
      <BrandPopup
        open={step === "brand"}
        title={edit ? t("form.editBrand") : undefined}
        initial={initial}
        submitLabel={save}
        // a brand the sub-category already has: shown, to use instead
        // (matched on the brand; shown with its own name, if it has one)
        // (editing: not the brand being changed itself)
        choices={brandGroups.filter((g) => !edit || g.key !== row?.groupKey).map((g) => ({ id: g.key, match: g.brand, name: productTitle(g) }))}
        onUse={(groupKey) => pickExisting({ groupKey })}
        onClose={closeAdd}
        onAdd={(typed) => (edit ? renameAdded(typed) : addPicked({ groupKey: `${NEW_BRAND}${typed.trim().replace(/\s+/g, " ").toLowerCase()}` }))}
      />
      <Sheet popup open={step === "pack"} title={t(kept ? "form.editPack" : "form.newPack")} closeLabel={t("close")} onClose={closeAdd}>
        {step === "pack" && kept && (
          <PackForm
            products={others}
            categoryId={kept.d.categoryId}
            subCategoryId={kept.d.subCategoryId}
            brand={kept.d.brand}
            name={kept.d.name}
            initial={kept.d}
            submitLabel={save}
            onAdd={changeDraftPack}
          />
        )}
        {step === "pack" && !kept && (
          <PackForm
            products={allProducts}
            categoryId={draft.categoryId!}
            subCategoryId={draft.subCategoryId!}
            brand={draft.brand!}
            name={draft.name ?? null}
            onAdd={(pack) =>
              keepDraft({
                categoryId: draft.categoryId!,
                categoryName: draft.categoryName!,
                subCategoryId: draft.subCategoryId!,
                subCategoryName: draft.subCategoryName!,
                brand: draft.brand!,
                name: draft.name ?? null,
                ...pack,
              })
            }
          />
        )}
      </Sheet>
    </>
  );
}

// the GST % most of a sub-category's pack sizes already have (none when it has none)
function usualGst(products: ProductGroup[], subCategoryId: string) {
  const counts = new Map<number, number>();
  for (const g of products.filter((g) => g.subCategoryId === subCategoryId))
    for (const p of g.packs) if (p.gstPercent != null) counts.set(p.gstPercent, (counts.get(p.gstPercent) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

// the new pack size as rows (label left, boxes right): Pack size with its unit (the sub-category's own, fixed when it
// has one) and × how many in a pack, then GST % (the sub-category's usual one filled in); then Add. Something missing:
// the box red and one line under Add; a pack size the brand already has: said under Add
function PackForm({
  products,
  categoryId,
  subCategoryId,
  brand,
  name,
  onAdd,
  initial = null,
  submitLabel,
}: {
  products: ProductGroup[];
  categoryId: string;
  subCategoryId: string;
  brand: string;
  name: string | null;
  onAdd: (pack: { packSizeCode: Code; packSize: number; packCount: number; gstPercent: number }) => void;
  // (the row's pen: the pack size added, to change; and Save for Add)
  initial?: { packSizeCode: Code; packSize: number; packCount: number; gstPercent: number } | null;
  submitLabel?: string;
}) {
  const t = useTranslations("products.items");
  // the category's unit, fixed when its products have one
  const units = categoryUnits(products, categoryId) as Code[];
  const lockedUnit = units.length === 1 ? units[0] : undefined;
  const unitChoices = units.length > 1 ? units : CODES;
  const [packSize, setPackSize] = useState(initial ? String(initial.packSize) : "");
  const [packCount, setPackCount] = useState(initial ? String(initial.packCount) : "1");
  const [unit, setUnit] = useState<Code>(initial?.packSizeCode ?? units[0] ?? "KGS");
  const [gst, setGst] = useState(() => {
    if (initial) return String(initial.gstPercent);
    const usual = usualGst(products, subCategoryId);
    return usual == null ? "" : String(usual);
  });
  const [tried, setTried] = useState(false);
  const [duplicate, setDuplicate] = useState<string | null>(null);

  const bad = { size: !wholeAbove0(packSize) || !wholeAbove0(packCount), gst: !percent(gst) };

  function add(e: React.FormEvent) {
    e.preventDefault();
    e.stopPropagation();
    setTried(true);
    setDuplicate(null);
    if (bad.size || bad.gst) return;
    const size = Number(packSize);
    const count = Number(packCount);
    const there = products.some(
      (g) =>
        g.subCategoryId === subCategoryId &&
        g.brand === brand &&
        (g.name ?? null) === name &&
        g.packs.some((p) => p.packSize === size && p.packSizeCode === unit && p.packCount === count),
    );
    if (there) return setDuplicate(packLabel(size, unit, count));
    onAdd({ packSizeCode: unit, packSize: size, packCount: count, gstPercent: Number(gst) });
  }

  return (
    <form onSubmit={add} noValidate className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-5">
        {/* pack size, its unit and × how many make one pack */}
        <div className={fieldRow}>
          <span>
            {t("form.packSize")}
            <RequiredMark />
          </span>
          <div className="flex min-w-0 items-center gap-1.5">
            <NumberInput
              autoFocus
              aria-label={t("form.packSize")}
              value={packSize}
              maxDigits={5}
              placeholder="25"
              onChange={(v) => {
                setPackSize(v.replace(/^0+/, ""));
                setDuplicate(null);
              }}
              aria-invalid={(tried && bad.size) || undefined}
              className={cn("tabular min-h-11 w-full min-w-0 px-2 text-right text-base", fieldClass(tried && bad.size))}
            />
            {lockedUnit ? (
              <span className="grid min-h-11 shrink-0 place-items-center px-1 text-base">{t(`form.units.${unit}`)}</span>
            ) : (
              <div className="w-16 shrink-0">
                <PickMenu
                  label={t("form.packUnit")}
                  current={t(`form.units.${unit}`)}
                  options={unitChoices.map((c) => ({ id: c, name: t(`form.units.${c}`) }))}
                  picked={unit}
                  onPick={(c) => setUnit(c as Code)}
                  matchWidth
                  valueEnd
                />
              </div>
            )}
            <PackCountInput value={packCount} onChange={setPackCount} invalid={tried && bad.size} />
          </div>
        </div>
        {/* GST % */}
        <div className={pickRow}>
          <span>
            {t("gstLabel")}
            <RequiredMark />
          </span>
          <GstPicker value={gst} onPick={setGst} invalid={tried && bad.gst} pickEnd />
        </div>
      </div>

      {/* Add, always tappable; what's wrong under it */}
      <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
        <SubmitButton busy={false} keepFocus>
          {submitLabel ?? t("form.add")}
        </SubmitButton>
        {tried && (bad.size || bad.gst) && <FieldMessage className="mt-0">{t("form.errors.fill")}</FieldMessage>}
        {duplicate && <FieldMessage className="mt-0">{t("form.errors.duplicate", { packs: duplicate })}</FieldMessage>}
      </footer>
    </form>
  );
}
