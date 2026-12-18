"use client";

import { useTranslations } from "next-intl";
import { useEffect } from "react";

import { fieldClass } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { NumberInput } from "~/components/ui/number-input";
import { RequiredMark } from "~/components/ui/required-mark";
import { packLabel } from "~/lib/format";
import { cn } from "~/lib/utils";
import { isNewName } from "~/providers/categories";

import { PickMenu } from "../../stock/pick-menu";
import { fieldRow, pickRow } from "../../transaction/shared/form-basics";
import { BrandField, type ProductsStatus } from "./brand-field";
import { CategoryFields } from "./category-fields";
import { GstPicker } from "./gst-picker";
import { NewTag } from "./new-tag";
import { CODES, emptyPack, type PackDraft, packProblems, settle, unitsOf, wholeAbove0 } from "./pack-draft";
import { PackCountInput } from "./pack-count-input";
import { brandChars } from "./product-details";
import type { ProductGroup } from "./product-tile";

// every value sits at the right end of its box, as in the rows
const input = (bad: boolean) =>
  cn(
    "min-h-11 w-full min-w-0 px-3 text-right text-base placeholder:text-chestnut/50",
    fieldClass(bad),
  );

// a product's details as they're typed
export type ProductDraft = {
  categoryId: string | null;
  subCategoryId: string | null;
  brand: string;
  name: string;
  hsn: string;
  pack: PackDraft;
};

// none, or 4 or 8 digits
export const hsnOk = (hsn: string) => hsn === "" || /^(\d{4}|\d{8})$/.test(hsn);

// what's missing or wrong in them (the pack size's: packProblems)
export const fieldProblems = (d: Omit<ProductDraft, "pack">) => ({
  category: !d.categoryId,
  subCategory: !d.subCategoryId,
  brand: d.brand.trim() === "" || d.brand.trim().length > 50,
  name: d.name.trim().length > 50,
  hsn: !hsnOk(d.hsn),
});

// the optional name, and the HSN (4 or 8 digits)
export function NameAndHsn({
  name,
  hsn,
  onChange,
  tried,
}: {
  name: string;
  // null: not asked
  hsn: string | null;
  onChange: (patch: { name?: string; hsn?: string }) => void;
  tried: boolean;
}) {
  const t = useTranslations("products.items");
  const badHsn = tried && hsn !== null && !hsnOk(hsn);
  return (
    <>
      <label className={fieldRow}>
        <span className="gap-1">
          {t("name")} <span className="text-xs opacity-60">{t("form.optional")}</span>
        </span>
        <input
          value={name}
          maxLength={50}
          onChange={(e) => onChange({ name: brandChars(e.target.value) })}
          className={input(tried && name.trim().length > 50)}
        />
      </label>
      {hsn !== null && (
        <label className={fieldRow}>
          <span>{t("hsn")}</span>
          <input
            value={hsn}
            inputMode="numeric"
            maxLength={8}
            placeholder="1006"
            onChange={(e) => onChange({ hsn: e.target.value.replace(/\D/g, "").slice(0, 8) })}
            aria-invalid={badHsn || undefined}
            className={cn(input(badHsn), "tabular")}
          />
        </label>
      )}
    </>
  );
}

// Product details, the photo aside: category, sub-category and brand, then (once there's a brand) pack size, name, HSN and GST %. The Products page's Add
// and Edit product draw them, and a purchase's New product. Another sub-category clears the brand and what's under it,
// another brand the pack size and GST % (not while editing: `keep`)
export function ProductFields({
  value,
  onChange,
  onRestart,
  products,
  status,
  keep = false,
  fixedUnit,
  sizeLocked = false,
  duplicate,
  tried,
  suggest,
}: {
  // names read off a purchase bill (Auto fill) to add: + Category, + Sub-category and + Brand open in turn with them,
  // and nothing filled in is cleared as they're picked
  suggest?: { category: string; sub: string };
  value: ProductDraft;
  onChange: (patch: Partial<ProductDraft>) => void;
  // the pack size started again: what goes with it (its cost) does too
  onRestart?: () => void;
  // every product, inactive too
  products: ProductGroup[];
  // whether they're in yet
  status: ProductsStatus;
  keep?: boolean;
  // the unit, when it's the product's own (a pack size added to it, or Edit)
  fixedUnit?: PackDraft["packSizeCode"];
  // the pack size can't change any more: plain text
  sizeLocked?: boolean;
  // the pack size typed is there already
  duplicate: boolean;
  tried: boolean;
}) {
  const t = useTranslations("products.items");
  const { categoryId, subCategoryId, brand, name, hsn, pack } = value;
  const bad = fieldProblems(value);
  const wrong = packProblems(pack);

  // change the pack size; rate and price fill each other in
  const update = (patch: Partial<PackDraft>) => onChange({ pack: settle({ ...pack, ...patch }) });
  const unit = t(`form.units.${pack.packSizeCode}`);
  // the pack by name ("25 kg", "1 ltr × 10")
  const packName =
    wholeAbove0(pack.packSize) && wholeAbove0(pack.packCount)
      ? packLabel(Number(pack.packSize), pack.packSizeCode, Number(pack.packCount))
      : t("form.pack");

  // an existing category picked: its unit is the one its products are sold in (kg, ltr ...), in every sub-category, and
  // can't be changed; a category sold in more than one unit offers only those
  const subUnits = unitsOf(products, categoryId);
  const lockedUnit = fixedUnit ?? (subUnits.length === 1 ? subUnits[0] : undefined);
  const unitChoices = subUnits.length > 1 ? subUnits : CODES;
  // (picking such a category sets that unit at once)
  useEffect(() => {
    const to = lockedUnit ?? (subUnits.length > 1 && !subUnits.includes(pack.packSizeCode) ? subUnits[0] : undefined);
    if (to && to !== pack.packSizeCode) update({ packSizeCode: to });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when the category's units change, or the pack is emptied
  }, [lockedUnit, subUnits.join("|"), pack.packSizeCode]);

  // the pack size typed isn't one this brand has in its sub-category (once the products are in; Edit's is its own)
  const sameBrand = (g: ProductGroup) =>
    g.subCategoryId === subCategoryId && g.brand.trim().toLowerCase() === brand.trim().toLowerCase();
  const newSize =
    !sizeLocked &&
    !!status.products &&
    wholeAbove0(pack.packSize) &&
    wholeAbove0(pack.packCount) &&
    !products.some(
      (g) =>
        sameBrand(g) &&
        g.packs.some(
          (p) =>
            p.packSize === Number(pack.packSize) &&
            p.packSizeCode === pack.packSizeCode &&
            p.packCount === Number(pack.packCount),
        ),
    );

  return (
    <>
      {/* category, then its sub-categories (+ New) */}
      <CategoryFields
        categoryId={categoryId}
        subCategoryId={subCategoryId}
        added={products.filter((g) => isNewName(g.categoryId) || isNewName(g.subCategoryId))}
        onChange={(patch) => {
          // the brands belong to the sub-category: a new one clears the brand picked, and the pack size, GST %
          // and price under it
          const another = patch.subCategoryId !== subCategoryId && !keep && !suggest;
          if (another) onRestart?.();
          onChange({ ...patch, ...(another ? { brand: "", pack: emptyPack(0, fixedUnit) } : {}) });
        }}
        categoryInvalid={tried && bad.category}
        subInvalid={tried && bad.subCategory}
        labelClass={pickRow}
        pickEnd
        suggest={suggest}
      />

      {/* everything after the sub-category shows once one is picked */}
      {categoryId && subCategoryId && (
        <>
          {/* brand: the sub-category's brands as an accordion with + Brand */}
          <BrandField
            products={products.filter((g) => g.subCategoryId === subCategoryId)}
            status={status}
            value={brand}
            onChange={(b) => {
              // another brand: its pack size, GST %, price and cost start again
              const another = b.trim().toLowerCase() !== brand.trim().toLowerCase() && !keep && !suggest;
              if (another) onRestart?.();
              onChange({ brand: b, ...(another ? { pack: emptyPack(0, fixedUnit) } : {}) });
            }}
            invalid={tried && bad.brand}
            labelClass={pickRow}
            suggest={!!suggest}
          />
          {/* the rest once there's a brand: the pack size, then its name and HSN (shared with an order item's), then GST % */}
          {brand.trim() !== "" && (
            <>
              {/* pack size: the size, and beside it its unit */}
              <div className={fieldRow}>
                <span>
                  {t("form.packSize")}
                  <RequiredMark />
                  <NewTag show={newSize} />
                </span>
                {/* Edit, once it's been used: the size as plain text */}
                {sizeLocked ? (
                  <span className="tabular flex min-h-11 items-center justify-end text-base">{packName}</span>
                ) : (
                <div className="flex min-w-0 items-start gap-2">
                  <NumberInput
                    aria-label={t("form.packSize")}
                    value={pack.packSize}
                    maxDigits={5}
                    placeholder="25"
                    onChange={(v) => update({ packSize: v.replace(/^0+/, "") })}
                    aria-invalid={(tried && wrong.size) || duplicate || undefined}
                    className={cn(input((tried && wrong.size) || duplicate), "tabular")}
                  />
                  {/* the unit: plain text, a little apart, when it's the product's or an existing sub-category's; a
                      dropdown for a new product */}
                  {lockedUnit ? (
                    <span className="ml-2 grid min-h-11 shrink-0 place-items-center text-base">
                      {unit}
                    </span>
                  ) : (
                    // narrow (the units are short), so the size keeps room; its list opens in place, under
                    // it, so the sheet's edge never cuts it off
                    <div className="w-[4.25rem] shrink-0">
                      <PickMenu
                        label={t("form.packUnit")}
                        current={unit}
                        options={unitChoices.map((c) => ({ id: c, name: t(`form.units.${c}`) }))}
                        picked={pack.packSizeCode}
                        onPick={(c) =>
                          update({ packSizeCode: c as PackDraft["packSizeCode"] })
                        }
                        matchWidth
                        inFlow
                        valueEnd
                        className="gap-1 px-2"
                      />
                    </div>
                  )}
                  {/* × how many of that size make one pack */}
                  <PackCountInput
                    value={pack.packCount}
                    onChange={(packCount) => update({ packCount })}
                    invalid={(tried && wrong.size) || duplicate}
                  />
                </div>
                )}
                {/* the product already has this pack size: said under the boxes */}
                {duplicate && (
                  <FieldMessage className="mt-0">
                    {t("form.errors.duplicate", {
                      packs: packLabel(Number(pack.packSize), pack.packSizeCode, Number(pack.packCount)),
                    })}
                  </FieldMessage>
                )}
              </div>

              <NameAndHsn name={name} hsn={hsn} onChange={onChange} tried={tried} />

              {/* GST %, which the price and cost are split by */}
              <div className={pickRow}>
                <span>
                  {t("gstLabel")}
                  <RequiredMark />
                </span>
                <GstPicker
                  value={pack.gstPercent}
                  onPick={(gstPercent) => update({ gstPercent })}
                  invalid={tried && wrong.gst}
                  pickEnd
                />
              </div>
            </>
          )}
        </>
      )}
    </>
  );
}
