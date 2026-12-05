"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { fieldClass } from "~/components/ui/card-form";
import { Hint } from "~/components/ui/hint";
import { Spinner } from "~/components/ui/icons/spinner";
import { NumberInput } from "~/components/ui/number-input";
import { packLabel, titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";
import { useCategories } from "~/providers/categories";
import { useProducts } from "~/providers/products";

import { ProductImage, productTitle } from "../../product/products/product-tile";
import { PickMenu } from "../pick-menu";

// whole packs, up to a million
const QTY_MAX = 1_000_000;
export const quantityOk = (v: string) => /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= QTY_MAX;

// a new godown's Product details: the packs already sitting in it (blank = none), the products filtered by category
// and sub-category, each with its image and name over a table of its pack sizes and their quantity boxes
export function OpeningStock({
  quantities,
  onChange,
  wrong,
  hide,
  showHint = true,
}: {
  // off in a count's Add product
  showHint?: boolean;
  quantities: Record<string, string>;
  // pack sizes left out (a count's Add product: those already on the godown's list)
  hide?: Set<string>;
  onChange: (productId: string, quantity: string) => void;
  // pack sizes whose quantity isn't a whole number from 1 to a million
  wrong: Set<string>;
}) {
  const t = useTranslations("stock.form");
  const read = useProducts({ includeInactive: false }, true);
  const categories = useCategories(false, true);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [subCategoryId, setSubCategoryId] = useState<string | null>(null);

  // the products for the picked category and sub-category
  const subs = categories.categories?.find((c) => c.id === categoryId)?.subCategories ?? [];
  const offered = (read.products ?? [])
    .map((g) => (hide ? { ...g, packs: g.packs.filter((p) => !hide.has(p.productId)) } : g))
    .filter((g) => g.packs.length > 0);
  const shown = offered.filter(
    (g) =>
      (!categoryId || g.categoryId === categoryId) &&
      (!subCategoryId || g.subCategoryId === subCategoryId),
  );
  const category = categories.categories?.find((c) => c.id === categoryId);
  const sub = subs.find((s) => s.id === subCategoryId);

  return (
    <div className="flex flex-col gap-3">
      {showHint && <Hint className="text-sm">{t("openingHint")}</Hint>}

      {/* category, then sub-category (a new category starts the sub-category again) */}
      <div className="flex flex-wrap gap-2">
        <PickMenu
          label={t("category")}
          current={category ? titleCase(category.name) : t("allCategories")}
          options={[
            { id: null, name: t("allCategories") },
            ...(categories.categories ?? []).map((c) => ({
              id: c.id as string | null,
              name: titleCase(c.name),
            })),
          ]}
          picked={categoryId}
          onPick={(id) => {
            setCategoryId(id);
            setSubCategoryId(null);
          }}
          className="min-h-9 w-auto"
        />
        <PickMenu
          label={t("subCategory")}
          current={sub ? titleCase(sub.name) : t("allSubCategories")}
          options={[
            { id: null, name: t("allSubCategories") },
            ...subs.map((s) => ({ id: s.id as string | null, name: titleCase(s.name) })),
          ]}
          picked={subCategoryId}
          onPick={setSubCategoryId}
          disabled={subs.length === 0}
          className="min-h-9 w-auto"
        />
      </div>

      {/* the products: each with a quantity box per pack size */}
      {read.loading ? (
        <p className="flex items-center justify-center gap-2 py-10 text-chestnut/70">
          <Spinner />
        </p>
      ) : offered.length === 0 ? (
        <p className="py-10 text-center text-chestnut/70">{t("noProducts")}</p>
      ) : shown.length === 0 ? (
        <p className="py-10 text-center text-chestnut/70">{t("noMatch")}</p>
      ) : (
        shown.map((group) => (
          // the image and the product, then a table of its pack sizes (left) and their quantity boxes (right)
          <section
            key={group.key}
            className="flex flex-col gap-3 rounded-control border border-chestnut/20 p-3"
          >
            <div className="flex min-w-0 items-center gap-3">
              <ProductImage
                group={group}
                imageUrl={group.imageUrl}
                className="size-16 shrink-0 [&_span]:text-xl"
              />
              <div className="min-w-0">
                <h3 className="truncate font-heading text-base font-bold leading-6">
                  {productTitle(group)}
                </h3>
                <p className="truncate text-xs text-chestnut/70">
                  {titleCase(group.categoryName)} | {titleCase(group.subCategoryName)}
                </p>
              </div>
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-chestnut/15 text-xs text-chestnut/70">
                  <th scope="col" className="pb-1.5 text-left font-medium">
                    {t("packSize")}
                  </th>
                  <th scope="col" className="pb-1.5 text-right font-medium">
                    {t("quantityHead")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {group.packs.map((pack) => {
                  const label = packLabel(pack.packSize, pack.packSizeCode, pack.packCount);
                  return (
                    <tr
                      key={pack.productId}
                      className="border-b border-chestnut/10 last:border-b-0"
                    >
                      <td className="tabular py-1.5">{label}</td>
                      <td className="py-1.5 text-right">
                        <NumberInput
                          aria-label={t("quantity", { pack: label })}
                          value={quantities[pack.productId] ?? ""}
                          maxDigits={7}
                          onChange={(v) => onChange(pack.productId, v)}
                          placeholder="0"
                          aria-invalid={wrong.has(pack.productId) || undefined}
                          className={cn(
                            "tabular min-h-10 w-24 px-2.5 text-right text-base placeholder:text-chestnut/40",
                            fieldClass(wrong.has(pack.productId)),
                          )}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        ))
      )}
    </div>
  );
}
