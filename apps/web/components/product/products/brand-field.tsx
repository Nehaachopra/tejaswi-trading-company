"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { fieldClass, SubmitButton } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { RequiredMark } from "~/components/ui/required-mark";
import { Sheet } from "~/components/ui/sheet";
import { titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";

import { fieldRow } from "../../transaction/shared/form-basics";
import { type Place, PlacePicker } from "../../transaction/shared/place-picker";
import { NewTag } from "./new-tag";
import { ExistsBox } from "./exists-box";
import { type NameChoice, nameMatch } from "./similar";
import { brandChars } from "./product-details";
import { type ProductGroup, ProductImage } from "./product-tile";

// a brand's length, as the products table takes it
const BRAND_MAX = 50;

// whether the products are in (useProducts, as it is)
export type ProductsStatus = { products: unknown; loadFailed: boolean };

// Brand as an accordion, as Sub-category: the brands the sub-category's products already have, every one open as a row
// until one is picked, then collapsed to it with ▾; the last row, + Brand, opens a popup card with the name. A brand is
// just the product's own word, so a new one is picked straight away (nothing to save first); one the sub-category
// already has is shown, with Use it (picked) and Enter new, as a category's name is
export function BrandField({
  products,
  status,
  value,
  onChange,
  invalid,
  labelClass,
  suggest = false,
}: {
  // the brand came off a purchase bill (Auto fill): one the sub-category hasn't got opens + Brand with it, to check
  // against the close ones
  suggest?: boolean;
  // the sub-category's products, whose brands are the choices (A–Z)
  products: Pick<ProductGroup, "brand" | "imageUrl" | "subCategoryName">[];
  // the products' own reading: till they're in, the brands can't all be shown
  status: ProductsStatus;
  // the brand picked or added, as typed
  value: string;
  onChange: (brand: string) => void;
  invalid: boolean;
  labelClass: string;
}) {
  const t = useTranslations("products.items");
  const [adding, setAdding] = useState(false);
  // what + Brand opens with (a bill's brand)
  const [initial, setInitial] = useState("");

  // the brands, and one added here (not on any product yet) as a choice too
  const key = (b: string) => b.trim().toLowerCase();
  const brands = [...new Set(products.map((g) => key(g.brand)))].sort();
  const photoOf = (brand: string) => products.find((g) => key(g.brand) === brand && g.imageUrl)?.imageUrl ?? null;
  const places: Place<string>[] = brands.map((b) => ({ id: b, name: titleCase(b), disabled: false }));
  // (a new one, added here: an × to take it off, and no + Brand)
  if (value.trim() !== "" && !brands.includes(key(value)))
    places.push({ id: key(value), name: titleCase(value.trim()), disabled: false, removable: true });

  // a bill's brand the sub-category hasn't got: + Brand with it, once the brands are in
  const offered = useRef(false);
  useEffect(() => {
    if (!suggest || offered.current || !status.products || value.trim() === "") return;
    offered.current = true;
    if (brands.includes(key(value))) return;
    setInitial(value.trim());
    setAdding(true);
    // (once, as the brands come in)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status.products]);

  return (
    <>
      <div className={labelClass}>
        <span>
          {t("brand")}
          <RequiredMark />
          {/* (once the brands are in: one the sub-category hasn't got) */}
          <NewTag show={!!status.products && value.trim() !== "" && !brands.includes(key(value))} />
        </span>
        <PlacePicker
          label={t("brand")}
          places={places}
          value={value.trim() === "" ? null : key(value)}
          onPick={(id) => onChange(id)}
          invalid={invalid}
          pickEnd
          waiting={status.products ? null : { failed: status.loadFailed, text: t(status.loadFailed ? "loadError" : "loading") }}
          // the + row's words: just what it adds
          addLabel={t("brand")}
          onAdd={() => {
            setInitial("");
            setAdding(true);
          }}
          // × on the one added: + Brand opens with its name, to change (nothing changes till another name is added)
          onRemove={() => {
            setInitial(value.trim());
            setAdding(true);
          }}
          removeLabel={(name) => t("form.removeAdded", { name })}
        />
      </div>

      {/* + Brand: its name in a popup card; a brand already listed is shown, to use instead */}
      <Sheet popup open={adding} title={t("form.newBrand")} closeLabel={t("close")} onClose={() => setAdding(false)}>
        {adding && (
          <BrandForm
            initial={initial}
            choices={brands.map((b) => ({ id: b, match: b, name: b }))}
            photoOf={photoOf}
            // (one that has brands has its name on their products)
            subName={titleCase(products[0]?.subCategoryName ?? "")}
            // the same one again: nothing changes, so the pack size under it isn't cleared
            onUse={(brand) => {
              if (key(brand) !== key(value)) onChange(brand);
              setAdding(false);
            }}
            onAdd={(name) => {
              if (key(name) !== key(value)) onChange(name);
              setAdding(false);
            }}
          />
        )}
      </Sheet>
    </>
  );
}

// the new brand's name as a row (label left, box right), then Add; an empty one is said under the box; one the
// sub-category already has shows under it, with Use it (picked instead) and Enter new
function BrandForm({
  subName,
  choices,
  photoOf,
  onUse,
  onAdd,
  initial,
}: {
  initial: string;
  // the sub-category, named when it has such a brand
  subName: string;
  choices: NameChoice[];
  // the photo of one of them (its initials without one), shown beside its name
  photoOf: (brand: string) => string | null;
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
            heading={t(found.exact ? "form.errors.brandTaken" : "form.errors.brandSimilar", { name: subName })}
            name={titleCase(found.choice.name)}
            image={
              <ProductImage
                group={{ brand: found.choice.name }}
                imageUrl={photoOf(found.choice.id)}
                className="size-11 shrink-0 [&_span]:text-base"
              />
            }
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
          {t("form.add")}
        </SubmitButton>
      </footer>
    </form>
  );
}
