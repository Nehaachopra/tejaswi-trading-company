"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { fieldClass, SubmitButton } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { RequiredMark } from "~/components/ui/required-mark";
import { Sheet } from "~/components/ui/sheet";
import { titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";
import { isNewName, newName, newNameId, useCategories } from "~/providers/categories";

import { fieldRow } from "../../transaction/shared/form-basics";
import { PlacePicker } from "../../transaction/shared/place-picker";
import { ExistsBox } from "./exists-box";
import { NewTag } from "./new-tag";
import type { ProductGroup } from "./product-tile";
import { type NameChoice, nameMatch } from "./similar";

// a category's or sub-category's name, as the categories tables take it
const NAME_MAX = 50;

const NONE: never[] = [];

// Category, then its sub-categories (shown once a category is picked), each an accordion as Paid from: every choice
// open as a row until one is picked, then collapsed to it with ▾; the last row, + Category / + Sub-category, opens a
// popup card with the name. A new one isn't saved here: it's picked as `new:<name>` and made only when the product
// is saved (sent with it, made in the same save), so a form left unsaved leaves no category behind. A new category is
// picked and its popup closes (its sub-category is added from the Sub-category row's + Sub-category)
export function CategoryFields({
  categoryId,
  subCategoryId,
  added = NONE,
  onChange,
  categoryInvalid = false,
  subInvalid,
  labelClass,
  pickEnd = false,
  suggest,
}: {
  // names read off a purchase bill (Auto fill), to add: the category's popup opens with its name (one already there by
  // that exact name is just picked), then once there's a category the sub-category's. Close names show, to use instead
  suggest?: { category: string; sub: string };
  categoryId: string | null;
  subCategoryId: string | null;
  // products added on the same form and not saved yet: their new categories and sub-categories are choices too
  added?: Pick<ProductGroup, "categoryId" | "subCategoryId">[];
  onChange: (patch: { categoryId?: string | null; subCategoryId: string | null }) => void;
  categoryInvalid?: boolean;
  subInvalid: boolean;
  labelClass: string;
  // every value at the right end (Add product's rows)
  pickEnd?: boolean;
}) {
  const t = useTranslations("products.items");
  const tc = useTranslations("products.categories");
  const categories = useCategories(true);
  // the categories (with their sub-categories) aren't in yet
  const waiting = categories.categories
    ? null
    : { failed: categories.loadFailed, text: tc(categories.loadFailed ? "loadError" : "loading") };
  const [adding, setAdding] = useState<"category" | "sub" | null>(null);
  // what the popup opens with (a bill's name; empty from + Category / + Sub-category)
  const [initial, setInitial] = useState("");
  const add = (what: "category" | "sub", name = "") => {
    setInitial(name);
    setAdding(what);
  };

  // the active categories, and the new one typed (not saved yet) as a choice too
  const active = (categories.categories ?? []).filter((c) => c.isActive);
  const categoryPlaces = active.map((c) => ({ id: c.id, name: titleCase(c.name), disabled: false }));
  const newPlaces = (ids: (string | null)[]) =>
    [...new Set(ids)].flatMap((id) => (id && isNewName(id) ? [{ id, name: titleCase(newName(id)), disabled: false }] : []));
  const newCategories = newPlaces([...added.map((p) => p.categoryId), categoryId]);
  // (the one added here, not one another product on the form has too: an × to take it off, and no + Category)
  categoryPlaces.push(
    ...newCategories.map((p) => ({ ...p, removable: p.id === categoryId && !added.some((a) => a.categoryId === p.id) })),
  );

  // the picked category's active sub-categories (a new category has none yet), and a new one typed
  const category = active.find((c) => c.id === categoryId);
  const subPlaces = (category?.subCategories ?? [])
    .filter((s) => s.isActive)
    .map((s) => ({ id: s.id, name: titleCase(s.name), disabled: false }));
  const newSubs = newPlaces([...added.filter((p) => p.categoryId === categoryId).map((p) => p.subCategoryId), subCategoryId]);
  subPlaces.push(
    ...newSubs.map((p) => ({ ...p, removable: p.id === subCategoryId && !added.some((a) => a.subCategoryId === p.id) })),
  );

  // a name an active one already has isn't added again: it's shown, to use instead (a sub-category's within its
  // category); an inactive one's can be: saving switches that one back on
  const newChoices = (places: { id: string }[]) => places.map((p) => ({ id: p.id, match: newName(p.id), name: newName(p.id) }));
  const categoryChoices = [...active.map((c) => ({ id: c.id, match: c.name, name: c.name })), ...newChoices(newCategories)];
  const subChoices = [
    ...(category?.subCategories ?? []).filter((s) => s.isActive).map((s) => ({ id: s.id, match: s.name, name: s.name })),
    ...newChoices(newSubs),
  ];

  // a bill's names: the category first (once the categories are in), then its sub-category once there's a category
  const started = useRef(false);
  const subNext = useRef(false);
  useEffect(() => {
    if (!suggest || started.current || !categories.categories) return;
    started.current = true;
    subNext.current = true;
    if (categoryId || !suggest.category) return;
    const found = nameMatch(suggest.category, categoryChoices);
    if (found?.exact) onChange({ categoryId: found.choice.id, subCategoryId: null });
    else add("category", suggest.category);
    // (once, as the categories come in)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categories.categories]);
  useEffect(() => {
    if (!suggest || !subNext.current || !categoryId || adding === "category") return;
    subNext.current = false;
    if (subCategoryId || !suggest.sub) return;
    const found = nameMatch(suggest.sub, subChoices);
    if (found?.exact) onChange({ subCategoryId: found.choice.id });
    else add("sub", suggest.sub);
    // (as the category is picked, or its popup closes)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoryId, adding, categories.categories]);

  return (
    <>
      {/* category: the list, then + Category */}
      <div className={labelClass}>
        <span>
          {t("category")}
          <RequiredMark />
          <NewTag show={!!categoryId && isNewName(categoryId)} />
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
          waiting={waiting}
          addLabel={t("category")}
          onAdd={() => add("category")}
          // × on the one added: + Category opens with its name, to change (nothing changes till another name is added)
          onRemove={(id) => add("category", newName(id))}
          removeLabel={(name) => t("form.removeAdded", { name })}
        />
      </div>

      {/* its sub-categories, once a category is picked: the list, then + Sub-category */}
      {categoryId && (
        <div className={labelClass}>
          <span>
            {t("subCategory")}
            <RequiredMark />
            <NewTag show={!!subCategoryId && isNewName(subCategoryId)} />
          </span>
          <PlacePicker
            label={t("subCategory")}
            places={subPlaces}
            value={subCategoryId}
            onPick={(id) => onChange({ subCategoryId: id })}
            invalid={subInvalid}
            pickEnd={pickEnd}
            waiting={waiting}
            addLabel={t("subCategory")}
            onAdd={() => add("sub")}
            onRemove={(id) => add("sub", newName(id))}
            removeLabel={(name) => t("form.removeAdded", { name })}
          />
        </div>
      )}

      {/* the popups: a new category, or a new sub-category */}
      <NamePopup
        open={adding === "category"}
        title={t("form.newCategory")}
        errors="categories"
        initial={initial}
        // (the one being changed isn't one to match against)
        choices={categoryChoices.filter((c) => c.id !== categoryId || !isNewName(c.id))}
        // the same one again: nothing changes, so nothing under it is cleared
        onUse={(id) => {
          if (id !== categoryId) onChange({ categoryId: id, subCategoryId: null });
          setAdding(null);
        }}
        onClose={() => {
          // (closed without one: no sub-category popup after it)
          subNext.current = false;
          setAdding(null);
        }}
        onAdd={(name) => {
          if (newNameId(name) !== categoryId) onChange({ categoryId: newNameId(name), subCategoryId: null });
          setAdding(null);
        }}
      />
      <NamePopup
        open={adding === "sub"}
        title={t("form.newSubCategory")}
        errors="subCategories"
        initial={initial}
        choices={subChoices.filter((c) => c.id !== subCategoryId || !isNewName(c.id))}
        onUse={(id) => {
          if (id !== subCategoryId) onChange({ subCategoryId: id });
          setAdding(null);
        }}
        onClose={() => setAdding(null)}
        onAdd={(name) => {
          if (newNameId(name) !== subCategoryId) onChange({ subCategoryId: newNameId(name) });
          setAdding(null);
        }}
      />
    </>
  );
}

// a new category's or sub-category's name as a popup card: Name as a row (label left, box right), then Add. An empty
// name is said under the box; one already there shows under it, with Use it (picked instead) and Enter new
export function NamePopup({
  open,
  title,
  errors,
  choices,
  onUse,
  onClose,
  onAdd,
  initial = "",
  submitLabel,
}: {
  open: boolean;
  title: string;
  errors: "categories" | "subCategories";
  // (a purchase order row's pen: the name added, to change; and Save for Add)
  initial?: string;
  submitLabel?: string;
  // the ones already there: the same name or one close to it shows, to use instead
  choices: NameChoice[];
  onUse: (id: string) => void;
  onClose: () => void;
  onAdd: (name: string) => void;
}) {
  const t = useTranslations("products.items");
  const te = useTranslations(`products.${errors}`);
  return (
    <Sheet popup open={open} title={title} closeLabel={t("close")} onClose={onClose}>
      {/* (a fresh form each time it opens) */}
      {open && (
        <NameForm te={te} initial={initial} choices={choices} onUse={onUse} onAdd={onAdd} addLabel={submitLabel ?? t("form.add")} />
      )}
    </Sheet>
  );
}

function NameForm({
  te,
  initial,
  choices,
  onUse,
  onAdd,
  addLabel,
}: {
  te: ReturnType<typeof useTranslations>;
  initial: string;
  choices: NameChoice[];
  onUse: (id: string) => void;
  onAdd: (name: string) => void;
  addLabel: string;
}) {
  const [name, setName] = useState(initial);
  const [error, setError] = useState<"invalidName" | null>(null);
  const box = useRef<HTMLInputElement>(null);
  // the name typed is one already there: shown under the box while it is
  const found = nameMatch(name, choices);

  function add(e: React.FormEvent) {
    e.preventDefault();
    // (this popup sits inside the product form in React's tree: without this, its submit would submit that one too)
    e.stopPropagation();
    const trimmed = name.trim().replace(/\s+/g, " ");
    if (trimmed === "" || trimmed.length > NAME_MAX) return setError("invalidName");
    // (the same one already there: its box shows; Use it or Enter new. One only close to it: Use it, or Add goes on)
    if (found?.exact) return;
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
            ref={box}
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
        {found && (
          <ExistsBox
            heading={te(found.exact ? "errors.taken" : "errors.similar")}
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
          {addLabel}
        </SubmitButton>
      </footer>
    </form>
  );
}
