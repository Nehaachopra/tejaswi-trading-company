"use client";

import { Pencil } from "lucide-react";
import { useTranslations } from "next-intl";

// Edit order, beside the type in a dispatch's or an arrival's summary (the admin's)
export function EditOrderButton({ onClick }: { onClick: () => void }) {
  const t = useTranslations("transactions.sale");
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-9 shrink-0 items-center gap-1.5 rounded-control border border-chestnut/35 px-3 text-xs font-semibold hover:bg-chestnut/[0.06]"
    >
      <Pencil className="size-3.5 shrink-0" aria-hidden /> {t("editOrder")}
    </button>
  );
}
