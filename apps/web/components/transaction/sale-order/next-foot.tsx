"use client";

import { ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";

import { FieldMessage } from "~/components/ui/field-message";

import { SlotNumber } from "../shared/slot-number";
import { useSaleOrder } from "./state";

// the Products stage's end, as a sale's Cart button: Items with how many on the left, Next on the right, and
// what's still missing once it was tapped. Always in view on a phone, above the bottom bar
export function NextFoot() {
  const { rows, next, tried, complete, missingOf } = useSaleOrder();
  const ts = useTranslations("transactions.sale");
  const tr = useTranslations("transactions.receipt");
  // (the rows with a quantity)
  const count = rows.filter((r) => Number(r.quantity) > 0).length;
  return (
    <div className="max-lg:sticky max-lg:bottom-[calc(4rem+1px+env(safe-area-inset-bottom))] max-lg:z-10 max-lg:-mx-1 max-lg:bg-ivory max-lg:px-1 max-lg:pb-6">
      <button
        type="button"
        data-recheck
        onClick={next}
        className="mt-2 flex w-full items-center justify-between overflow-hidden rounded-control bg-chestnut px-2 text-ivory shadow-[0_0_5px_0] shadow-chestnut/40 transition-colors hover:shadow-chestnut/60"
      >
        <span className="flex items-baseline gap-3 px-2.5 py-2.5">
          <span className="text-sm">{ts("items")}</span>
          <SlotNumber value={count} className="font-heading text-lg font-extrabold" />
        </span>
        <span className="flex shrink-0 items-center gap-3 px-2">
          {tr("next")}
          <ChevronRight className="size-4 shrink-0" aria-hidden />
        </span>
      </button>
      {tried && !complete.products && <FieldMessage className="mt-2">{missingOf("products")}</FieldMessage>}
    </div>
  );
}
