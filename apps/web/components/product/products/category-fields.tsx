"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { fieldClass, SubmitButton } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { RequiredMark } from "~/components/ui/required-mark";
import { Sheet } from "~/components/ui/sheet";
import { titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";
import { isNewName, newName, newNameId, useCategories } from "~/providers/categories";

import { fieldRow } from "../../transaction/shared/form-basics";
import { PlacePicker } from "../../transaction/shared/place-picker";

// a category's or sub-category's name, as the categories tables take it
const NAME_MAX = 50;

// Category, then its sub-categories (shown once a category is picked), each an accordion as Paid from: every choice
// open as a row until one is picked, then collapsed to it with ▾; the last row, + Category / + Sub-category, opens a
// popup card with the name. A new one isn't saved here: it's picked as `new:<name>` and made only when the product
// is saved (sent with it, made in the same save), so a form left unsaved leaves no category behind. A new category
// opens the sub-category's popup next, as it has none yet
export function CategoryFields({
  categoryId,
  subCategoryId,
  onChange,
  categoryInvalid = false,
  subInvalid,
  labelClass,
  pickEnd = false,
}: {
  categoryId: string | null;
  subCategoryId: string | null;
  onChange: (patch: { categoryId?: string; subCategoryId: string | null }) => void;
  categoryInvalid?: boolean;
  subInvalid: boolean;
  labelClass: string;
  // every value at the right end (Add product's rows)
  pickEnd?: boolean;
}) {
  const t = useTranslations("products.items");
  const categories = useCategories(true);
  const [adding, setAdding] = useState<"category" | "sub" | null>(null);

  // the active categories, and the new one typed (not saved yet) as a choice too
  const active = (categories.categories ?? []).filter((c) => c.isActive);
  const categoryPlaces = active.map((c) => ({ id: c.id, name: titleCase(c.name), disabled: false }));
  if (categoryId && isNewName(categoryId))
    categoryPlaces.push({ id: categoryId, name: titleCase(newName(categoryId)), disabled: false });

  // the picked category's active sub-categories (a new category has none yet), and a new one typed
  const category = active.find((c) => c.id === categoryId);
  const subPlaces = (category?.subCategories ?? [])
    .filter((s) => s.isActive)
    .map((s) => ({ id: s.id, name: titleCase(s.name), disabled: false }));
  if (subCategoryId && isNewName(subCategoryId))
    subPlaces.push({ id: subCategoryId, name: titleCase(newName(subCategoryId)), disabled: false });

  // a name an active one already has can't be added again (a sub-category's within its category); an inactive one's
  // can: saving switches that one back on
  const takenCategory = (name: string) => active.some((c) => c.name === name);
  const takenSub = (name: string) =>
    !!category?.subCategories.some((s) => s.isActive && s.name === name);

  return (
    <>
      {/* category: the list, then + Category */}
      <div className={labelClass}>
        <span>
          {t("category")}
          <RequiredMark />
        </span>
        <PlacePicker
          label={t("category")}
          places={categoryPlaces}
          value={categoryId}
          onPick={(id) => {
            if (id !== categoryId) onChange({ categoryId: id, subCategoryId: null });
          }}
          invalid={categoryInvalid}
          pickEnd={pickEnd}
          // the + row's words: just what it adds
          addLabel={t("category")}
          onAdd={() => setAdding("category")}
        />
      </div>

      {/* its sub-categories, once a category is picked: the list, then + Sub-category */}
      {categoryId && (
        <div className={labelClass}>
          <span>
            {t("subCategory")}
            <RequiredMark />
          </span>
          <PlacePicker
            label={t("subCategory")}
            places={subPlaces}
            value={subCategoryId}
            onPick={(id) => onChange({ subCategoryId: id })}
            invalid={subInvalid}
            pickEnd={pickEnd}
            addLabel={t("subCategory")}
            onAdd={() => setAdding("sub")}
          />
        </div>
      )}

      {/* the popups: a new category (then its first sub-category), or a new sub-category */}
      <NamePopup
        open={adding === "category"}
        title={t("form.newCategory")}
        errors="categories"
        taken={takenCategory}
        onClose={() => setAdding(null)}
        onAdd={(name) => {
          onChange({ categoryId: newNameId(name), subCategoryId: null });
          setAdding("sub");
        }}
      />
      <NamePopup
        open={adding === "sub"}
        title={t("form.newSubCategory")}
        errors="subCategories"
        taken={takenSub}
        onClose={() => setAdding(null)}
        onAdd={(name) => {
          onChange({ subCategoryId: newNameId(name) });
          setAdding(null);
        }}
      />
    </>
  );
}

// a new category's or sub-category's name as a popup card: Name as a row (label left, box right), then Add. An empty
// or already used name is said under the box, in the words of what's being added
function NamePopup({
  open,
  title,
  errors,
  taken,
  onClose,
  onAdd,
}: {
  open: boolean;
  title: string;
  errors: "categories" | "subCategories";
  taken: (name: string) => boolean;
  onClose: () => void;
  onAdd: (name: string) => void;
}) {
  const t = useTranslations("products.items");
  const te = useTranslations(`products.${errors}`);
  return (
    <Sheet popup open={open} title={title} closeLabel={t("close")} onClose={onClose}>
      {/* (a fresh form each time it opens) */}
      {open && <NameForm te={te} taken={taken} onAdd={onAdd} addLabel={t("form.add")} />}
    </Sheet>
  );
}

function NameForm({
  te,
  taken,
  onAdd,
  addLabel,
}: {
  te: ReturnType<typeof useTranslations>;
  taken: (name: string) => boolean;
  onAdd: (name: string) => void;
  addLabel: string;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState<"invalidName" | "taken" | null>(null);

  function add(e: React.FormEvent) {
    e.preventDefault();
    // (this popup sits inside the product form in React's tree: without this, its submit would submit that one too)
    e.stopPropagation();
    const trimmed = name.trim().replace(/\s+/g, " ");
    if (trimmed === "" || trimmed.length > NAME_MAX) return setError("invalidName");
    if (taken(trimmed.toLowerCase())) return setError("taken");
    onAdd(trimmed.toLowerCase());
  }

  return (
    <form onSubmit={add} noValidate className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-5">
        <label className={fieldRow}>
          <span>
            {te("nameLabel")}
            <RequiredMark />
          </span>
          <input
            autoFocus
            value={name}
            maxLength={NAME_MAX}
            onChange={(e) => {
              setName(e.target.value.replace(/[^\p{L}\d &.'-]/gu, ""));
              setError(null);
            }}
            aria-invalid={error ? true : undefined}
            className={cn(
              "min-h-11 w-full min-w-0 px-3 text-base placeholder:text-chestnut/60",
              fieldClass(!!error),
            )}
          />
          {error && <FieldMessage className="mt-0">{te(`errors.${error}`)}</FieldMessage>}
        </label>
      </div>

      {/* Add, always tappable */}
      <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
        <SubmitButton busy={false}>{addLabel}</SubmitButton>
      </footer>
    </form>
  );
}
