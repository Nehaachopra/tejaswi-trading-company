"use client";

import { Plus } from "lucide-react";
import type { ReactNode } from "react";

import { FieldMessage } from "~/components/ui/field-message";
import { packLabel } from "~/lib/format";
import { cn } from "~/lib/utils";

import type { Pack } from "../../product/products/product-tile";
import { ToCartButton } from "../shared/products-stage";
import { useSaleEntry } from "./state";

// the parts the sale's two products stages share (see BrowseStage and OrderStage)

// a search: every word typed is somewhere in the words of what's listed. A pack size reads as "25 kg" and "25kg"
export const wordsOf = (search: string) => search.trim().toLowerCase().split(/\s+/).filter(Boolean);
export const matches = (words: string[], text: string) =>
  words.every((w) => text.toLowerCase().includes(w));
export function sizeText(pack: Pick<Pack, "packSize" | "packSizeCode" | "packCount">) {
  const size = packLabel(pack.packSize, pack.packSizeCode, pack.packCount);
  return `${size} ${size.replace(/\s+/g, "")}`;
}

// the stage's list. On a wide screen, a box scrolled up and down above the Cart button, the list bar staying
// at its top. On a phone the page itself scrolls, so the cards get the whole screen: the list bar stays under the
// header, the Cart button above the bottom bar
export function StageBox({ children }: { children: ReactNode }) {
  const { order, othersOpen } = useSaleEntry();
  return (
    <div
      className={cn(
        "-mx-1 flex flex-col gap-4 px-1 py-0.5 lg:min-h-72 lg:overflow-y-auto lg:overscroll-contain lg:[scrollbar-width:thin]",
        // (a dispatch's other products have Back above them)
        order && othersOpen ? "lg:max-h-[calc(100dvh-21rem)]" : "lg:max-h-[calc(100dvh-18rem)]",
      )}
    >
      {children}
    </div>
  );
}

// a section of cards, as the Products page's categories: its name stuck under the list bar while its cards scroll under
// it
export function StageSection({ name, children }: { name: string; children: ReactNode }) {
  return (
    <section aria-label={name} className="flex flex-col gap-3">
      <div className="sticky top-[calc(3.875rem+var(--list-bar-h,6rem))] z-[5] -mx-1 bg-ivory px-1 lg:top-[calc(var(--list-bar-h,6rem)-0.125rem)]">
        <h3 className="truncate py-2 font-heading text-lg font-bold">
          {name}
        </h3>
      </div>
      {children}
    </section>
  );
}

// on from a dispatch's order items to Other products
function AddOthersButton({ className }: { className: string }) {
  const { t, showItems } = useSaleEntry();
  return (
    <button
      type="button"
      onClick={() => showItems(true)}
      className={cn(
        "min-h-11 items-center justify-center gap-2 rounded-control border border-chestnut/35 px-5 text-sm font-semibold hover:bg-chestnut/[0.06]",
        className,
      )}
    >
      <Plus className="size-4.5 shrink-0" aria-hidden /> {t("addOthers")}
    </button>
  );
}

// on to the cart, and what's still missing once it was tapped: always in view on a phone, above the bottom bar (and its
// raised +). On a dispatch's order items, Add other products is on its left; on a phone it's at the end of the items
// instead, and scrolls with them
export function StageFoot() {
  const { order, othersOpen, cartRows, itemsTotal, next, checking, tried, complete, missingOf } = useSaleEntry();
  const onItems = !!order && !othersOpen;
  return (
    <>
      {onItems && <AddOthersButton className="flex w-full sm:hidden" />}
      <div className="max-lg:sticky max-lg:bottom-[calc(4rem+1px+env(safe-area-inset-bottom))] max-lg:z-10 max-lg:-mx-1 max-lg:bg-ivory max-lg:px-1 max-lg:pb-6">
        <div className="flex gap-2">
          {onItems && <AddOthersButton className="mt-2 hidden shrink-0 sm:flex" />}
          <div className="min-w-0 flex-1">
            <ToCartButton count={cartRows.length} itemsTotal={itemsTotal} onNext={() => void next()} busy={checking} />
          </div>
        </div>
        {tried && !complete.products && <FieldMessage className="mt-2">{missingOf("products")}</FieldMessage>}
      </div>
    </>
  );
}
