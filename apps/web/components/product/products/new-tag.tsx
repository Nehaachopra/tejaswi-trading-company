"use client";

import { useTranslations } from "next-intl";

// a small "New" pill after a field's label in Add product: the category, sub-category, brand or pack size picked isn't
// there yet, and is made with the product
export function NewTag({ show }: { show: boolean }) {
  const t = useTranslations("products.items.form");
  if (!show) return null;
  return (
    <span className="ml-2 inline-flex rounded-full bg-chestnut px-2 py-0.5 align-middle text-[10px] font-semibold uppercase tracking-wide text-ivory">
      {t("newTag")}
    </span>
  );
}
