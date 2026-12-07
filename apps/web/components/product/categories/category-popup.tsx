"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useLayoutEffect, useRef, useState } from "react";

import { fieldClass, SubmitButton } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { Hint } from "~/components/ui/hint";
import { Spinner } from "~/components/ui/icons/spinner";
import { RequiredMark } from "~/components/ui/required-mark";
import { Sheet } from "~/components/ui/sheet";
import { Switch } from "~/components/ui/switch";
import { toast } from "~/components/ui/toast";
import { titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";
import { type Category, useCategoryActions, useCategoryCache } from "~/providers/categories";
import { useProducts } from "~/providers/products";

import { fieldRow } from "../../transaction/shared/form-basics";
import { type ProductGroup, TileTop } from "../products/product-tile";
import { type CategoryError, categoryError, NAME_MAX, nameProblem } from "./category-errors";

type Pane = "main" | "subs";

// a category's popup, opened from its tile: its Name and Active as rows (label left, box right), then Sub-categories ›,
// which slides the card to its sub-categories, each with its products under it (‹ slides back), as the product details
// card's Godowns. Save at the bottom keeps a changed name and Active
export function CategoryPopup({
  category,
  onClose,
}: {
  category: Category | null;
  onClose: () => void;
}) {
  const t = useTranslations("products.categories");
  return (
    <Sheet
      popup
      open={!!category}
      title={category ? titleCase(category.name) : ""}
      closeLabel={t("close")}
      onClose={onClose}
    >
      {/* (a fresh body for each category opened, so its draft starts from what's saved) */}
      {category && <CategoryPopupBody key={category.id} category={category} onClose={onClose} />}
    </Sheet>
  );
}

function CategoryPopupBody({ category, onClose }: { category: Category; onClose: () => void }) {
  const t = useTranslations("products.categories");
  const cache = useCategoryCache();
  const { rename, setActive } = useCategoryActions();
  const activeLabel = useId();

  // the draft: the name and Active, copied once on opening
  const [name, setName] = useState(titleCase(category.name));
  const [isActive, setIsActive] = useState(category.isActive);
  const [error, setError] = useState<CategoryError | null>(null);
  // a refused switch-off (it still has active products): a new key each tap, so the reason shows afresh
  const [refused, setRefused] = useState(0);
  const busy = rename.isPending || setActive.isPending;

  // the two panes side by side; the frame as tall as the one showing
  const [pane, setPane] = useState<Pane>("main");
  const mainRef = useRef<HTMLDivElement>(null);
  const subsRef = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | undefined>(undefined);
  useLayoutEffect(() => {
    const shown = (pane === "main" ? mainRef : subsRef).current;
    if (!shown) return;
    const fit = () => setHeight(shown.offsetHeight);
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(shown);
    return () => watch.disconnect();
  }, [pane]);
  // on sliding, the cursor goes to the ‹ row (or back to Sub-categories ›)
  const back = useRef<HTMLButtonElement>(null);
  const open = useRef<HTMLButtonElement>(null);
  const slide = (to: Pane) => {
    setPane(to);
    setTimeout(() => (to === "main" ? open : back).current?.focus({ preventScroll: true }), 320);
  };

  // Save: the name checked here, then the server checks it too (it may be taken); then Active
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const problem = nameProblem(name);
    if (problem) return setError(problem);
    const typed = name.trim().toLowerCase();
    try {
      if (typed !== category.name) {
        const renamed = await rename.mutateAsync({ id: category.id, name });
        cache.updateCategory(category.id, { name: renamed.name });
      }
      if (isActive !== category.isActive) {
        await setActive.mutateAsync({ id: category.id, isActive });
        cache.updateCategory(category.id, { isActive });
      }
      cache.sync();
      toast.success(t("toast.saved", { name: titleCase(typed) }));
      onClose();
    } catch (err) {
      const key = categoryError(err);
      if (key === "invalidName" || key === "taken") return setError(key);
      if (key === "hasProducts") return setRefused((n) => n + 1);
      toast.error(t(`errors.${key}`));
    }
  }

  return (
    <form onSubmit={(e) => void save(e)} noValidate className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
        <div
          className="overflow-clip transition-[height] duration-300 motion-reduce:transition-none"
          style={{ height }}
        >
          <div
            className={cn(
              "flex w-[200%] items-start transition-transform duration-300 ease-out motion-reduce:transition-none",
              pane === "subs" && "-translate-x-1/2",
            )}
          >
            {/* Name, Active, then Sub-categories › */}
            <div
              ref={mainRef}
              inert={pane !== "main"}
              className="flex w-1/2 min-w-0 flex-col gap-3 px-5 py-5"
            >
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

              {/* Active: can't be switched off while it has active products (said under it) */}
              <div className={fieldRow}>
                <span id={activeLabel}>{t("active")}</span>
                <span className="flex min-h-11 items-center">
                  <Switch
                    on={isActive}
                    onFlip={(on) => {
                      if (!on && category.activeProducts > 0) return setRefused((n) => n + 1);
                      setRefused(0);
                      setIsActive(on);
                    }}
                    labelledBy={activeLabel}
                  />
                </span>
                {refused > 0 && (
                  <FieldMessage key={refused} className="mt-0">
                    {t("errors.hasProducts")}
                  </FieldMessage>
                )}
                {/* what being active means, as the godown popup's Active */}
                <Hint className="text-xs">{t("activeHint")}</Hint>
              </div>

              {/* Sub-categories and › : slides to them */}
              <button
                ref={open}
                type="button"
                onClick={() => slide("subs")}
                className="flex min-h-12 w-full items-center justify-between gap-3 border-t border-chestnut/15 pt-2 text-left text-sm font-semibold"
              >
                <span>{t("subCategoriesLabel")}</span>
                <span className="grid size-8 shrink-0 place-items-center rounded-control">
                  <ChevronRight className="size-5" aria-hidden />
                </span>
              </button>
            </div>

            {/* the sub-categories, each with its products, with ‹ back on top */}
            <div
              ref={subsRef}
              inert={pane !== "subs"}
              className="flex w-1/2 min-w-0 flex-col gap-2 px-5 pb-5"
            >
              <button
                ref={back}
                type="button"
                onClick={() => slide("main")}
                className="flex min-h-12 w-full items-center gap-1.5 border-b border-chestnut/15 text-left text-sm font-semibold"
              >
                <ChevronLeft className="size-5 shrink-0" aria-hidden />
                {t("subCategoriesLabel")}
              </button>
              {pane === "subs" && <SubCategoryProducts category={category} />}
            </div>
          </div>
        </div>
      </div>

      {/* Save, always tappable */}
      <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
        <SubmitButton busy={busy}>{t("saveDetails")}</SubmitButton>
      </footer>
    </form>
  );
}

// each sub-category (its name and how many products, stuck to the top of the popup till its last row of cards; the
// sliding frame clips rather than scrolls, so it can stick), then its products, two cards to a row
function SubCategoryProducts({ category }: { category: Category }) {
  const t = useTranslations("products.categories");
  const list = useProducts({ categoryId: category.id, includeInactive: true });

  if (!list.products)
    return (
      <p className="flex justify-center py-8 text-sm text-chestnut/70">
        {list.loadFailed ? t("loadError") : <Spinner />}
      </p>
    );

  const subs = category.subCategories
    .map((s) => ({ ...s, products: list.products!.filter((g) => g.subCategoryName === s.name) }))
    .filter((s) => s.products.length > 0);
  if (subs.length === 0)
    return <p className="py-8 text-center text-sm text-chestnut/70">{t("noProducts")}</p>;

  return (
    <div className="flex flex-col gap-4">
      {subs.map((s) => (
        <section key={s.id} aria-label={titleCase(s.name)} className="flex flex-col gap-2">
          <h3 className="sticky top-0 z-10 flex items-baseline justify-between gap-3 bg-ivory py-2 font-heading text-base font-bold">
            <span className="truncate">{titleCase(s.name)}</span>
            <span className="flex shrink-0 items-baseline gap-2 font-sans text-sm font-normal">
              <span className="opacity-70">{t("productsLabel")}</span>
              <span className="tabular font-semibold">
                {s.products.length.toLocaleString("en-IN")}
              </span>
            </span>
          </h3>
          <ul className="grid grid-cols-2 gap-2">
            {s.products.map((g) => (
              <ProductRow key={g.key} group={g} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

// one product, as a product card on the Products page or in a godown: its pack sizes on top (none picked), then brand
// | name, category | sub-category and the photo
function ProductRow({ group }: { group: ProductGroup }) {
  return (
    <li className="flex min-w-0 flex-col gap-2 rounded-control border border-chestnut/20 p-2.5">
      <TileTop group={group} pack={group.packs[0]!} onPack={() => undefined} noPick />
    </li>
  );
}
