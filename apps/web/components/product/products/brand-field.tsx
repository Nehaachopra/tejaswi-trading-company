"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { fieldClass, SubmitButton } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { RequiredMark } from "~/components/ui/required-mark";
import { Sheet } from "~/components/ui/sheet";
import { titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";

import { fieldRow } from "../../transaction/shared/form-basics";
import { PlacePicker } from "../../transaction/shared/place-picker";
import { brandChars } from "./product-details";

// a brand's length, as the products table takes it
const BRAND_MAX = 50;

// Brand as an accordion, as Sub-category: the brands the sub-category's products already have, every one open as a row
// until one is picked, then collapsed to it with ▾; the last row, + Brand, opens a popup card with the name. A brand is
// just the product's own word, so a new one is picked straight away (nothing to save first)
export function BrandField({
  brands,
  value,
  onChange,
  invalid,
  labelClass,
}: {
  // the sub-category's brands, as saved (lower case)
  brands: string[];
  // the brand picked or added, as typed
  value: string;
  onChange: (brand: string) => void;
  invalid: boolean;
  labelClass: string;
}) {
  const t = useTranslations("products.items");
  const [adding, setAdding] = useState(false);

  // the brands, and one added here (not on any product yet) as a choice too
  const key = (b: string) => b.trim().toLowerCase();
  const places = brands.map((b) => ({ id: b, name: titleCase(b), disabled: false }));
  if (value.trim() !== "" && !brands.includes(key(value))) places.push({ id: key(value), name: titleCase(value.trim()), disabled: false });

  return (
    <>
      <div className={labelClass}>
        <span>
          {t("brand")}
          <RequiredMark />
        </span>
        <PlacePicker
          label={t("brand")}
          places={places}
          value={value.trim() === "" ? null : key(value)}
          onPick={(id) => onChange(id)}
          invalid={invalid}
          pickEnd
          // the + row's words: just what it adds
          addLabel={t("brand")}
          onAdd={() => setAdding(true)}
        />
      </div>

      {/* + Brand: its name in a popup card; a brand already listed is picked rather than added twice */}
      <Sheet popup open={adding} title={t("form.newBrand")} closeLabel={t("close")} onClose={() => setAdding(false)}>
        {adding && (
          <BrandForm
            onAdd={(name) => {
              onChange(brands.find((b) => b === key(name)) ?? name);
              setAdding(false);
            }}
          />
        )}
      </Sheet>
    </>
  );
}

// the new brand's name as a row (label left, box right), then Add; an empty one is said under the box
function BrandForm({ onAdd }: { onAdd: (name: string) => void }) {
  const t = useTranslations("products.items");
  const [name, setName] = useState("");
  const [error, setError] = useState(false);

  function add(e: React.FormEvent) {
    e.preventDefault();
    // (this popup sits inside the product form in React's tree: without this, its submit would submit that one too)
    e.stopPropagation();
    const trimmed = name.trim().replace(/\s+/g, " ");
    if (trimmed === "" || trimmed.length > BRAND_MAX) return setError(true);
    onAdd(trimmed);
  }

  return (
    <form onSubmit={add} noValidate className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-5">
        <label className={fieldRow}>
          <span>
            {t("brand")}
            <RequiredMark />
          </span>
          <input
            autoFocus
            value={name}
            maxLength={BRAND_MAX}
            placeholder={t("form.brandPlaceholder")}
            onChange={(e) => {
              setName(brandChars(e.target.value));
              setError(false);
            }}
            aria-invalid={error || undefined}
            className={cn("min-h-11 w-full min-w-0 px-3 text-base placeholder:text-chestnut/60", fieldClass(error))}
          />
          {error && <FieldMessage className="mt-0">{t("form.errors.brandName")}</FieldMessage>}
        </label>
      </div>

      {/* Add, always tappable */}
      <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
        <SubmitButton busy={false}>{t("form.add")}</SubmitButton>
      </footer>
    </form>
  );
}
