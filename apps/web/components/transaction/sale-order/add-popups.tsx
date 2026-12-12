"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { fieldClass, SubmitButton } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { NumberInput } from "~/components/ui/number-input";
import { RequiredMark } from "~/components/ui/required-mark";
import { Sheet } from "~/components/ui/sheet";
import { packLabel } from "~/lib/format";
import { cn } from "~/lib/utils";
import { newNameId } from "~/providers/categories";

import { NamePopup } from "../../product/products/category-fields";
import { categoryUnits, CODES, type Code, wholeAbove0 } from "../../product/products/pack-draft";
import { PackCountInput } from "../../product/products/pack-count-input";
import { PickMenu } from "../../stock/pick-menu";
import { fieldRow } from "../shared/form-basics";
import { type AddedItem, packKey, packParts } from "./catalog";
import { useSaleOrder } from "./state";

// a purchase order row's + Category / + Sub-category / + Pack size: the same popups as Add product's. A name's Add picks
// it on the row, the pack size's Add keeps the item on the order; nothing is made till its goods arrive
export function RowAddPopups() {
  const t = useTranslations("products.items");
  const tt = useTranslations("orders.rows");
  const { adding, rowAdding: row, addPicked, closeAdd, keepPack, allProducts, catalog, renameAdded } = useSaleOrder();
  if (!adding || !row) return null;
  const { step, edit } = adding;
  const save = edit ? tt("save") : undefined;
  // the names already there (editing: not the one being changed itself), the same one or one close to it shown to use
  // instead
  const choices = (list: { id: string; name: string }[], mine: string | null) =>
    list.filter((x) => !edit || x.id !== mine).map((x) => ({ id: x.id, match: x.name.toLowerCase(), name: x.name }));
  // every product of the row's category and the items added in it, but (the pen) the one being changed: it's no
  // duplicate of itself, nor does it fix its own unit
  const others = allProducts
    .filter((g) => g.categoryId === row.categoryId)
    .map((g) => ({ ...g, packs: edit && g.subCategoryId === row.subCategoryId ? g.packs.filter((p) => packKey(p) !== row.pack) : g.packs }));

  return (
    <>
      <NamePopup
        open={step === "category"}
        title={t(edit ? "form.editCategory" : "form.newCategory")}
        errors="categories"
        initial={edit ? catalog.categoryName(row.categoryId) : ""}
        submitLabel={save}
        choices={choices(catalog.categories, row.categoryId)}
        onUse={(id) => addPicked({ categoryId: id })}
        onClose={closeAdd}
        onAdd={(name) => (edit ? renameAdded(name) : addPicked({ categoryId: newNameId(name) }))}
      />
      <NamePopup
        open={step === "sub"}
        title={t(edit ? "form.editSubCategory" : "form.newSubCategory")}
        errors="subCategories"
        initial={edit ? catalog.subCategoryName(row.categoryId, row.subCategoryId) : ""}
        submitLabel={save}
        choices={choices(catalog.subCategories(row.categoryId), row.subCategoryId)}
        onUse={(id) => addPicked({ subCategoryId: id })}
        onClose={closeAdd}
        onAdd={(name) => (edit ? renameAdded(name) : addPicked({ subCategoryId: newNameId(name) }))}
      />
      <Sheet popup open={step === "pack"} title={t(edit ? "form.editPack" : "form.newPack")} closeLabel={t("close")} onClose={closeAdd}>
        {step === "pack" && (
          <PackForm
            units={categoryUnits(others, row.categoryId) as Code[]}
            taken={new Set(others.filter((g) => g.subCategoryId === row.subCategoryId).flatMap((g) => g.packs.map(packKey)))}
            initial={edit && row.pack ? packParts(row.pack) : null}
            submitLabel={save}
            onAdd={keepPack}
          />
        )}
      </Sheet>
    </>
  );
}

// the new pack size as a row (label left, boxes right): the size with its unit (the category's own, fixed when it has
// one) and × how many in a pack; then Add. Something missing: the box red and one line under Add; a pack size the
// sub-category already has: said under Add
function PackForm({
  units,
  taken,
  onAdd,
  initial,
  submitLabel,
}: {
  // the units the category is sold in already
  units: Code[];
  // the pack sizes the sub-category has
  taken: Set<string>;
  onAdd: (pack: Pick<AddedItem, "packSizeCode" | "packSize" | "packCount">) => void;
  // (the row's pen: the pack size added, to change; and Save for Add)
  initial: Pick<AddedItem, "packSizeCode" | "packSize" | "packCount"> | null;
  submitLabel?: string;
}) {
  const t = useTranslations("products.items");
  const lockedUnit = units.length === 1 ? units[0] : undefined;
  const unitChoices = units.length > 1 ? units : CODES;
  const [packSize, setPackSize] = useState(initial ? String(initial.packSize) : "");
  const [packCount, setPackCount] = useState(initial ? String(initial.packCount) : "1");
  const [unit, setUnit] = useState<Code>(initial?.packSizeCode ?? units[0] ?? "KGS");
  const [tried, setTried] = useState(false);
  const [duplicate, setDuplicate] = useState<string | null>(null);
  const bad = !wholeAbove0(packSize) || !wholeAbove0(packCount);

  function add(e: React.FormEvent) {
    e.preventDefault();
    e.stopPropagation();
    setTried(true);
    setDuplicate(null);
    if (bad) return;
    const pack = { packSizeCode: unit, packSize: Number(packSize), packCount: Number(packCount) };
    if (taken.has(packKey(pack))) return setDuplicate(packLabel(pack.packSize, unit, pack.packCount));
    onAdd(pack);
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
              aria-invalid={(tried && bad) || undefined}
              className={cn("tabular min-h-11 w-full min-w-0 px-2 text-right text-base", fieldClass(tried && bad))}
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
            <PackCountInput value={packCount} onChange={setPackCount} invalid={tried && bad} />
          </div>
        </div>
      </div>

      {/* Add, always tappable; what's wrong under it */}
      <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
        <SubmitButton busy={false} keepFocus>
          {submitLabel ?? t("form.add")}
        </SubmitButton>
        {tried && bad && <FieldMessage className="mt-0">{t("form.errors.fill")}</FieldMessage>}
        {duplicate && <FieldMessage className="mt-0">{t("form.errors.duplicate", { packs: duplicate })}</FieldMessage>}
      </footer>
    </form>
  );
}
