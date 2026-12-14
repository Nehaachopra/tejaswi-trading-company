"use client";

import { useTranslations } from "next-intl";

import { chip } from "../../transaction/shared/form-basics";

// a name typed in a + popup (category, sub-category, brand) that's already there: it, with Use it (picked instead) and
// Enter new (the box cleared); one only close to it: Use it alone (Add keeps the name typed), as a phone one of ours already has shows them with Use them and Change phone
export function ExistsBox({
  heading,
  name,
  image = null,
  onUse,
  onNew,
}: {
  heading: string;
  name: string;
  // beside its name (a brand: its photo)
  image?: React.ReactNode;
  onUse: () => void;
  // (none: no Enter new)
  onNew?: () => void;
}) {
  const t = useTranslations("products.items.form");
  // (the box typed in keeps its focus when one is pressed: on a phone the first tap would only close the keyboard)
  const keep = (e: React.PointerEvent) => e.preventDefault();
  return (
    <div className="flex flex-col gap-3 rounded-control border border-chestnut/40 bg-chestnut/4 p-3">
      <span className="text-xs font-semibold">{heading}</span>
      <span className="flex min-w-0 items-center gap-3 font-semibold">
        {image}
        {name}
      </span>
      <div className="flex flex-wrap gap-2">
        <button type="button" onPointerDown={keep} onClick={onUse} className={chip(true)}>
          {t("useIt")}
        </button>
        {onNew && (
          <button type="button" onPointerDown={keep} onClick={onNew} className={chip(false)}>
            {t("enterNew")}
          </button>
        )}
      </div>
    </div>
  );
}
