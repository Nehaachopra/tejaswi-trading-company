"use client";

import { CircleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { FilterSwitchRow, ListBar } from "~/components/ui/list-bar";
import { PAGE } from "~/components/ui/page-styles";
import { Spinner } from "~/components/ui/icons/spinner";
import { useCategories } from "~/providers/categories";

import { CategoryPie } from "./category-pie";
import { CategoryPopup } from "./category-popup";
import { CategoryRow } from "./category-row";

// the top of the products area: categories, each opening its popup (name, Active, sub-categories with their products)
export function CategoriesBoard() {
  const t = useTranslations("products.categories");
  const [showInactive, setShowInactive] = useState(false);
  // the categories, with or without the inactive ones
  const list = useCategories(showInactive);
  // the search: a category whose name, or one of whose sub-categories' names, holds what's typed
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const shown = query
    ? list.categories?.filter(
        (c) =>
          c.name.includes(query) ||
          c.subCategories.some((s) => s.name.toLowerCase().includes(query)),
      )
    : list.categories;

  // the category whose popup is open; read from the list each time, so the popup follows every change
  const [openId, setOpenId] = useState<string | null>(null);
  const opened = list.categories?.find((c) => c.id === openId) ?? null;

  return (
    <main className={`${PAGE} pb-16`}>
      {/* the page's name, for screen readers only: the tiles below say it visually */}
      <h1 className="sr-only">{t("title")}</h1>

      {/* the pie, a phone's width as the Stock page's insights, at the start of History's narrower column (no Add
          category: a category is made with its first product, in the new-product form, so an empty one never lingers) */}
      <div className="mx-auto w-full max-w-2xl">
        <div className="sm:w-[26.25rem]">
          <CategoryPie />
        </div>
      </div>

      {/* how many are listed, then Filter (Show inactive in a popup) and the search */}
      <ListBar
        count={shown ? shown.length : null}
        countLabel={t("countLabel", { count: shown?.length ?? 0 })}
        setCount={showInactive ? 1 : 0}
        onClear={() => setShowInactive(false)}
        showLabel={t("showCount", { count: shown?.length ?? 0 })}
        filters={
          <FilterSwitchRow label={t("showInactive")} on={showInactive} onFlip={setShowInactive} />
        }
        search={{ label: t("search"), value: search, onChange: setSearch }}
      />

      {/* the list: loading, error, empty, or the categories (rows on phones, two tiles across from sm) */}
      {list.loading ? (
        <p className="mt-16 flex items-center justify-center gap-2 text-ivory/70">
          <Spinner /> {t("loading")}
        </p>
      ) : !list.categories ? (
        <p role="alert" className="mt-16 flex items-center justify-center gap-2">
          <CircleAlert className="size-4" aria-hidden /> {t("loadError")}
        </p>
      ) : list.categories.length === 0 ? (
        <p className="mt-16 text-center text-ivory/70">{t("empty")}</p>
      ) : shown!.length === 0 ? (
        <p className="mt-16 text-center text-ivory/70">{t("noMatch")}</p>
      ) : (
        <ul className="mx-auto mt-4 grid w-full max-w-2xl gap-2 sm:grid-cols-2 sm:gap-3">
          {shown!.map((category) => (
            <CategoryRow
              key={category.id}
              category={category}
              onOpen={() => setOpenId(category.id)}
            />
          ))}
        </ul>
      )}

      {/* the open category's popup: its name, Active, and its sub-categories with their products */}
      <CategoryPopup category={opened} onClose={() => setOpenId(null)} />
    </main>
  );
}
