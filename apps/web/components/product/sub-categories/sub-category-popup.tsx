"use client";

import { useTranslations } from "next-intl";
import { useId, useState } from "react";

import { fieldClass, SubmitButton } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { Hint } from "~/components/ui/hint";
import { RequiredMark } from "~/components/ui/required-mark";
import { Sheet } from "~/components/ui/sheet";
import { Switch } from "~/components/ui/switch";
import { toast } from "~/components/ui/toast";
import { titleCase } from "~/lib/format";
import {
  type Category,
  type SubCategory,
  useCategoryCache,
  useSubCategoryActions,
} from "~/providers/categories";
import { useProductActions } from "~/providers/products";

import { fieldRow } from "../../transaction/shared/form-basics";
import {
  type CategoryError,
  categoryError,
  NAME_MAX,
  nameProblem,
} from "../categories/category-errors";

// a sub-category's popup, opened by Edit on its heading in the category popup: Name and Active as rows (label left,
// box right) with Active's hint, then Save, as the category popup itself
export function SubCategoryPopup({
  category,
  sub,
  onClose,
}: {
  category: Category;
  sub: SubCategory | null;
  onClose: () => void;
}) {
  const t = useTranslations("products.subCategories");
  return (
    <Sheet
      popup
      open={!!sub}
      title={sub ? titleCase(sub.name) : ""}
      closeLabel={t("close")}
      onClose={onClose}
    >
      {/* (a fresh body for each sub-category opened, so its draft starts from what's saved) */}
      {sub && <SubCategoryPopupBody key={sub.id} category={category} sub={sub} onClose={onClose} />}
    </Sheet>
  );
}

// why Active can't be flipped: switching off with active products in it, or on while its category is inactive
type Block = "hasProducts" | "categoryInactive";

function SubCategoryPopupBody({
  category,
  sub,
  onClose,
}: {
  category: Category;
  sub: SubCategory;
  onClose: () => void;
}) {
  const t = useTranslations("products.subCategories");
  const cache = useCategoryCache();
  const { rename, setActive } = useSubCategoryActions();
  const { refreshList } = useProductActions();
  const activeLabel = useId();

  // the draft: the name and Active, copied once on opening
  const [name, setName] = useState(titleCase(sub.name));
  const [isActive, setIsActive] = useState(sub.isActive);
  const [error, setError] = useState<CategoryError | null>(null);
  // a refused flip and why: a new tap each time, so the reason shows afresh
  const [refused, setRefused] = useState<{ why: Block; tap: number } | null>(null);
  const refuse = (why: Block) => setRefused((r) => ({ why, tap: (r?.tap ?? 0) + 1 }));

  // Save: the name checked here, then the server checks it too (it may be taken in this category); then Active
  async function save(e: React.FormEvent) {
    e.preventDefault();
    // (this popup sits inside the category popup's form in React's tree: without this, its submit would save and close
    // that one too)
    e.stopPropagation();
    const problem = nameProblem(name);
    if (problem) return setError(problem);
    const typed = name.trim().toLowerCase();
    try {
      if (typed !== sub.name) {
        const renamed = await rename.mutateAsync({ id: sub.id, name });
        cache.updateSub(category.id, sub.id, { name: renamed.name });
      }
      if (isActive !== sub.isActive) {
        await setActive.mutateAsync({ id: sub.id, isActive });
        cache.updateSub(category.id, sub.id, { isActive });
      }
      cache.sync();
      // the category popup's tiles and product cards show the new name
      refreshList();
      toast.success(t("toast.saved", { name: titleCase(typed) }));
      onClose();
    } catch (err) {
      const key = categoryError(err);
      if (key === "invalidName" || key === "taken") return setError(key);
      if (key === "hasProducts") return refuse(isActive ? "categoryInactive" : "hasProducts");
      toast.error(t(`errors.${key}`));
    }
  }

  return (
    <form onSubmit={(e) => void save(e)} noValidate className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-5">
        <label className={fieldRow}>
          <span>
            {t("nameLabel")}
            <RequiredMark />
          </span>
          <input
            value={name}
            maxLength={NAME_MAX}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
            aria-invalid={error ? true : undefined}
            className={`min-h-11 w-full min-w-0 px-3 text-base placeholder:text-chestnut/60 ${fieldClass(!!error)}`}
          />
          {error && (
            <FieldMessage className="mt-0">
              {t(`errors.${error}`, { name: titleCase(name.trim()) })}
            </FieldMessage>
          )}
        </label>

        {/* Active: not off while it has active products, not on while its category is inactive (said under it) */}
        <div className={fieldRow}>
          <span id={activeLabel}>{t("active")}</span>
          <span className="flex min-h-11 items-center">
            <Switch
              on={isActive}
              onFlip={(on) => {
                if (!on && sub.activeProducts > 0) return refuse("hasProducts");
                if (on && !category.isActive) return refuse("categoryInactive");
                setRefused(null);
                setIsActive(on);
              }}
              labelledBy={activeLabel}
            />
          </span>
          {refused && (
            <FieldMessage key={refused.tap} className="mt-0">
              {t(`errors.${refused.why}`)}
            </FieldMessage>
          )}
          {/* what being active means, as the category popup's Active */}
          <Hint className="text-xs">{t("activeHint")}</Hint>
        </div>
      </div>

      {/* Save, always tappable */}
      <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
        <SubmitButton busy={rename.isPending || setActive.isPending}>
          {t("saveDetails")}
        </SubmitButton>
      </footer>
    </form>
  );
}
