"use client";

import { ChevronLeft, ChevronRight, Pencil } from "lucide-react";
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
import { useProductActions, useProducts } from "~/providers/products";

import { fieldRow } from "../../transaction/shared/form-basics";
import { type ProductGroup, TileTop } from "../products/product-tile";
import { SubCategoryPopup } from "../sub-categories/sub-category-popup";
import { type CategoryError, categoryError, NAME_MAX, nameProblem } from "./category-errors";

const PANES = ["main", "subs", "products"] as const;
type Pane = (typeof PANES)[number];

// a category's popup, opened from its tile: its Name and Active as rows (label left, box right), then Sub-categories ›,
// which slides the card to its sub-categories as tiles (‹ slides back), as the product details
// card's Godowns; each sub-category's › slides on to its product cards. Save at the bottom keeps a changed name and
// Active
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
  const { refreshList } = useProductActions();
  const activeLabel = useId();

  // the draft: the name and Active, copied once on opening
  const [name, setName] = useState(titleCase(category.name));
  const [isActive, setIsActive] = useState(category.isActive);
  const [error, setError] = useState<CategoryError | null>(null);
  // a refused switch-off (it still has active products): a new key each tap, so the reason shows afresh
  const [refused, setRefused] = useState(0);
  const busy = rename.isPending || setActive.isPending;

  // three panes side by side (the category, its sub-categories, one sub-category's products); the frame as tall as the
  // one showing
  const [pane, setPane] = useState<Pane>("main");
  const at = PANES.indexOf(pane);
  const paneRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [height, setHeight] = useState<number | undefined>(undefined);
  useLayoutEffect(() => {
    const shown = paneRefs.current[at];
    if (!shown) return;
    const fit = () => setHeight(shown.offsetHeight);
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(shown);
    return () => watch.disconnect();
  }, [at]);
  // on sliding, the cursor goes to the ‹ row of the pane shown (or back to Sub-categories ›)
  const backRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const open = useRef<HTMLButtonElement>(null);
  const slide = (to: Pane) => {
    setPane(to);
    setTimeout(
      () =>
        (to === "main" ? open.current : backRefs.current[PANES.indexOf(to)])?.focus({
          preventScroll: true,
        }),
      320,
    );
  };
  // the sub-category whose products show on the third pane
  const [pickedId, setPickedId] = useState<string | null>(null);
  const picked = category.subCategories.find((s) => s.id === pickedId) ?? null;
  // its products (and every sub-category's count): read once the sub-categories are first opened
  const list = useProducts(
    { categoryId: category.id, includeInactive: true },
    pane !== "main" || !!pickedId,
  );

  // a ‹ row back to the pane before
  const backRow = (i: number, label: string) => (
    <button
      ref={(el) => {
        backRefs.current[i] = el;
      }}
      type="button"
      onClick={() => slide(PANES[i - 1]!)}
      className="flex min-h-12 w-full items-center gap-1.5 border-b border-chestnut/15 text-left text-sm font-semibold"
    >
      <ChevronLeft className="size-5 shrink-0" aria-hidden />
      <span className="truncate">{label}</span>
    </button>
  );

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
      refreshList();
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
            className="flex w-[300%] items-start transition-transform duration-300 ease-out motion-reduce:transition-none"
            style={{ transform: `translateX(-${(at * 100) / 3}%)` }}
          >
            {/* Name, Active, then Sub-categories › */}
            <div
              ref={(el) => {
                paneRefs.current[0] = el;
              }}
              inert={pane !== "main"}
              className="flex w-1/3 min-w-0 flex-col gap-3 px-5 py-5"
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

            {/* the sub-categories as tiles, with ‹ back on top */}
            <div
              ref={(el) => {
                paneRefs.current[1] = el;
              }}
              inert={pane !== "subs"}
              className="flex w-1/3 min-w-0 flex-col gap-2 px-5 pb-5"
            >
              {backRow(1, t("subCategoriesLabel"))}
              <SubCategoryTiles
                category={category}
                products={list.products}
                loadFailed={list.loadFailed}
                onOpen={(id) => {
                  setPickedId(id);
                  slide("products");
                }}
              />
            </div>

            {/* one sub-category's products, two cards to a row, with ‹ its name on top */}
            <div
              ref={(el) => {
                paneRefs.current[2] = el;
              }}
              inert={pane !== "products"}
              className="flex w-1/3 min-w-0 flex-col gap-2 px-5 pb-5"
            >
              {backRow(2, picked ? titleCase(picked.name) : t("subCategoriesLabel"))}
              {picked && list.products && (
                <ul className="grid grid-cols-2 gap-2 pt-1">
                  {list.products
                    .filter((g) => g.subCategoryId === picked.id)
                    .map((g) => (
                      <ProductRow key={g.key} group={g} />
                    ))}
                </ul>
              )}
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

// the sub-categories that hold products, each as a category tile: its name (with Inactive), then under a line how many
// products on the left, with Edit and › on the right (› slides to its products)
function SubCategoryTiles({
  category,
  products,
  loadFailed,
  onOpen,
}: {
  category: Category;
  products: ProductGroup[] | undefined;
  loadFailed: boolean;
  onOpen: (id: string) => void;
}) {
  const t = useTranslations("products.categories");
  const ts = useTranslations("products.subCategories");
  // the sub-category whose Edit popup is open; read from the category each time, so it follows every save
  const [editing, setEditing] = useState<string | null>(null);
  const edited = category.subCategories.find((s) => s.id === editing) ?? null;

  if (!products)
    return (
      <p className="flex justify-center py-8 text-sm text-chestnut/70">
        {loadFailed ? t("loadError") : <Spinner />}
      </p>
    );

  const subs = category.subCategories
    .map((s) => ({ ...s, count: products.filter((g) => g.subCategoryId === s.id).length }))
    .filter((s) => s.count > 0);
  if (subs.length === 0)
    return <p className="py-8 text-center text-sm text-chestnut/70">{t("noProducts")}</p>;

  return (
    <>
      <ul className="flex flex-col gap-2 pt-1">
        {subs.map((s) => (
          <li
            key={s.id}
            className={cn(
              "flex flex-col gap-2.5 rounded-control border p-3.5",
              s.isActive ? "border-chestnut/20" : "border-dashed border-chestnut/40",
            )}
          >
            {/* the name, with Inactive */}
            <h3 className="flex min-w-0 items-center gap-2 font-heading text-lg font-bold">
              <span className="truncate">{titleCase(s.name)}</span>
              {!s.isActive && (
                <span className="shrink-0 rounded-control border border-current px-2 py-0.5 font-sans text-xs font-semibold">
                  {t("inactive")}
                </span>
              )}
            </h3>

            {/* under a line: Products and its count, then Edit and › */}
            <div className="flex min-h-9 items-center justify-between gap-3 border-t border-chestnut/15 pt-2.5 text-sm">
              <span className="flex items-baseline gap-2">
                <span className="opacity-70">{t("productsLabel")}</span>
                <span className="tabular font-semibold">{s.count.toLocaleString("en-IN")}</span>
              </span>
              <span className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setEditing(s.id)}
                  aria-haspopup="dialog"
                  className="flex min-h-9 items-center gap-1.5 rounded-control border border-current/50 px-3 text-sm font-medium hover:border-current"
                >
                  <Pencil className="size-4" aria-hidden /> {ts("edit")}
                </button>
                <button
                  type="button"
                  onClick={() => onOpen(s.id)}
                  aria-label={`${t("productsLabel")}: ${titleCase(s.name)}`}
                  className="grid size-9 shrink-0 place-items-center rounded-control hover:bg-chestnut/8"
                >
                  <ChevronRight className="size-5" aria-hidden />
                </button>
              </span>
            </div>
          </li>
        ))}
      </ul>

      {/* a sub-category's Edit: its Name and Active */}
      <SubCategoryPopup category={category} sub={edited} onClose={() => setEditing(null)} />
    </>
  );
}

// one product, as a product card on the Products page or in a godown: its pack sizes on top (the picked one filled, its
// photo shown), then brand | name, category | sub-category and the photo
function ProductRow({ group }: { group: ProductGroup }) {
  const [selected, setSelected] = useState(group.packs[0]!.productId);
  const pack = group.packs.find((p) => p.productId === selected) ?? group.packs[0]!;
  return (
    <li className="flex min-w-0 flex-col gap-2 rounded-control border border-chestnut/20 p-2.5">
      <TileTop group={group} pack={pack} onPack={setSelected} />
    </li>
  );
}
