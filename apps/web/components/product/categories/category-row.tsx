"use client";

import { ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";

import type { RouterOutputs } from "@repo/trpc/client";

import { titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";

type Category = RouterOutputs["inventory"]["category"]["list"][number];

// one category as an order tile: its name (with Inactive), then under a line how many sub-categories and products,
// and the arrow at the right end. The whole tile opens its popup; an inactive one is dashed
export function CategoryRow({ category, onOpen }: { category: Category; onOpen: () => void }) {
  const t = useTranslations("products.categories");
  const subCategories = category.subCategories.filter((s) => s.isActive).length;

  return (
    <li
      className={cn(
        "relative flex flex-col justify-end gap-2.5 rounded-control border p-3.5",
        category.isActive
          ? "on-ivory border-ivory bg-ivory text-chestnut"
          : "border-dashed border-ivory/60 text-ivory",
      )}
    >
      {/* the name (the button stretched over the tile) with Inactive */}
      <span className="flex min-w-0 flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onOpen}
          aria-haspopup="dialog"
          className="min-w-0 truncate text-left font-heading text-xl font-bold after:absolute after:inset-0 after:rounded-control"
        >
          {titleCase(category.name)}
        </button>
        {!category.isActive && (
          <span className="shrink-0 rounded-control border border-current px-2 py-0.5 text-xs font-semibold">
            {t("inactive")}
          </span>
        )}
      </span>

      {/* under a line: how many sub-categories and products, the arrow at the right end */}
      <span
        className={cn(
          "flex min-h-9 items-center justify-between gap-3 border-t pt-2.5 text-sm",
          category.isActive ? "border-chestnut/15" : "border-ivory/30",
        )}
      >
        <span className="flex flex-wrap gap-x-4">
          <span className="flex items-baseline gap-2">
            <span className="opacity-70">{t("subCategoriesLabel")}</span>
            <span className="tabular font-semibold">{subCategories.toLocaleString("en-IN")}</span>
          </span>
          <span className="flex items-baseline gap-2">
            <span className="opacity-70">{t("productsLabel")}</span>
            <span className="tabular font-semibold">{category.activeProducts.toLocaleString("en-IN")}</span>
          </span>
        </span>
        <ChevronRight className="size-5 shrink-0 opacity-60" aria-hidden />
      </span>
    </li>
  );
}
