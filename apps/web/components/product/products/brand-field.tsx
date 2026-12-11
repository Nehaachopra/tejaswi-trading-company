"use client";

import { useTranslations } from "next-intl";
import { useRef, useState } from "react";

import { fieldClass, SubmitButton } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { RequiredMark } from "~/components/ui/required-mark";
import { Sheet } from "~/components/ui/sheet";
import { titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";

import { fieldRow } from "../../transaction/shared/form-basics";
import { PlacePicker } from "../../transaction/shared/place-picker";
import { ExistsBox } from "./exists-box";
import { type NameChoice, nameMatch } from "./similar";
import { brandChars } from "./product-details";

// a brand's length, as the products table takes it
const BRAND_MAX = 50;

// Brand as an accordion, as Sub-category: the brands the sub-category's products already have, every one open as a row
// until one is picked, then collapsed to it with ▾; the last row, + Brand, opens a popup card with the name. A brand is
// just the product's own word, so a new one is picked straight away (nothing to save first); one the sub-category
// already has is shown, with Use it (picked) and Enter new, as a category's name is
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

      {/* + Brand: its name in a popup card; a brand already listed is shown, to use instead */}
      <Sheet popup open={adding} title={t("form.newBrand")} closeLabel={t("close")} onClose={() => setAdding(false)}>
        {adding && (
          <BrandForm
            choices={brands.map((b) => ({ id: b, match: b, name: b }))}
            onUse={(brand) => {
              onChange(brand);
              setAdding(false);
            }}
            onAdd={(name) => {
              onChange(name);
              setAdding(false);
            }}
          />
        )}
      </Sheet>
    </>
  );
}

// + Brand's popup card on its own (a purchase order's row): the name, then Add
export function BrandPopup({
  open,
  choices,
  onUse,
  onClose,
  onAdd,
  title,
  initial = "",
  submitLabel,
}: {
  open: boolean;
  // (the row's pen: its own title, the brand added to change, and Save for Add)
  title?: string;
  initial?: string;
  submitLabel?: string;
  // the brands already there: the same one or one close to it shows, to use instead (its id is what Use it picks)
  choices: NameChoice[];
  onUse: (id: string) => void;
  onClose: () => void;
  onAdd: (name: string) => void;
}) {
  const t = useTranslations("products.items");
  return (
    <Sheet popup open={open} title={title ?? t("form.newBrand")} closeLabel={t("close")} onClose={onClose}>
      {open && <BrandForm initial={initial} submitLabel={submitLabel} choices={choices} onUse={onUse} onAdd={onAdd} />}
    </Sheet>
  );
}

// the new brand's name as a row (label left, box right), then Add; an empty one is said under the box; one the
// sub-category already has shows under it, with Use it (picked instead) and Enter new
function BrandForm({
  initial = "",
  submitLabel,
  choices,
  onUse,
  onAdd,
}: {
  initial?: string;
  submitLabel?: string;
  choices: NameChoice[];
  onUse: (id: string) => void;
  onAdd: (name: string) => void;
}) {
  const t = useTranslations("products.items");
  const [name, setName] = useState(initial);
  const [error, setError] = useState<"brandName" | null>(null);
  const box = useRef<HTMLInputElement>(null);
  const found = nameMatch(name, choices);

  function add(e: React.FormEvent) {
    e.preventDefault();
    // (this popup sits inside the product form in React's tree: without this, its submit would submit that one too)
    e.stopPropagation();
    const trimmed = name.trim().replace(/\s+/g, " ");
    if (trimmed === "" || trimmed.length > BRAND_MAX) return setError("brandName");
    // (the same one already there: its box shows; Use it or Enter new. One only close to it: Use it, or Add goes on)
    if (found?.exact) return;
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
            ref={box}
            autoFocus
            value={name}
            maxLength={BRAND_MAX}
            placeholder={t("form.brandPlaceholder")}
            onChange={(e) => {
              setName(brandChars(e.target.value));
              setError(null);
            }}
            aria-invalid={error ? true : undefined}
            className={cn("min-h-11 w-full min-w-0 px-3 text-base placeholder:text-chestnut/60", fieldClass(!!error))}
          />
          {error && <FieldMessage className="mt-0">{t(`form.errors.${error}`)}</FieldMessage>}
        </label>
        {found && (
          <ExistsBox
            heading={t(found.exact ? "form.errors.brandTaken" : "form.errors.brandSimilar")}
            name={titleCase(found.choice.name)}
            onUse={() => onUse(found.choice.id)}
            // the same one: Enter new clears the box; one only close to it: Use it alone (Add keeps the name typed)
            onNew={
              found.exact
                ? () => {
                    setName("");
                    box.current?.focus();
                  }
                : undefined
            }
          />
        )}
      </div>

      {/* Add, always tappable */}
      <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
        <SubmitButton busy={false} keepFocus>
          {submitLabel ?? t("form.add")}
        </SubmitButton>
      </footer>
    </form>
  );
}
