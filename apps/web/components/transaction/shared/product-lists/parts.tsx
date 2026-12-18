"use client";

import { ClipboardList, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { FieldMessage } from "~/components/ui/field-message";
import { packLabel } from "~/lib/format";
import { cn } from "~/lib/utils";

import type { Pack } from "../../../product/products/product-tile";
import { ToCartButton } from "../products-stage";

// the parts the two products stages share (see OrderItems and BrowseProducts), a sale's and a purchase's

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
// header, the Cart button above the bottom bar. `backAbove`: the stage has Back above it (an order's other products)
export function StageBox({
  backAbove = false,
  flat = false,
  children,
}: {
  backAbove?: boolean;
  // one part of a stage whose box holds two (an order's items, then other products): no scrolling of its own
  flat?: boolean;
  children: ReactNode;
}) {
  if (flat) return <div className="flex flex-col gap-4">{children}</div>;
  return (
    <div
      className={cn(
        // (relative: what's placed inside it, a screen reader's hidden words too, stays inside it and is cut off with
        // the rest, never stretching the page below)
        "relative -mx-1 flex flex-col gap-4 px-1 py-0.5 lg:min-h-72 lg:overflow-y-auto lg:overscroll-contain lg:[scrollbar-width:thin]",
        backAbove ? "lg:max-h-[calc(100dvh-21rem)]" : "lg:max-h-[calc(100dvh-18rem)]",
      )}
    >
      {children}
    </div>
  );
}

// the button beside the cart that moves between an order's items and other products: + Add other products, or back to
// Order items
export function AddOthersButton({
  onClick,
  className,
  back = false,
}: {
  onClick: () => void;
  className: string;
  back?: boolean;
}) {
  const t = useTranslations("transactions.sale");
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "min-h-11 items-center justify-center gap-2 rounded-control border border-chestnut/35 px-5 text-sm font-semibold hover:bg-chestnut/[0.06]",
        className,
      )}
    >
      {back ? (
        <ClipboardList className="size-4.5 shrink-0" aria-hidden />
      ) : (
        <Plus className="size-4.5 shrink-0" aria-hidden />
      )}{" "}
      {t(back ? "orderItems" : "addOthers")}
    </button>
  );
}

// a part's heading in a stage holding two (an order's items, then other products): its name, as a stage's
export function PartHeading({ label }: { label: string }) {
  return <h3 className="text-xs font-semibold uppercase tracking-[0.08em] opacity-60">{label}</h3>;
}

// on to the cart, and what's still missing once it was tapped: always in view on a phone, above the bottom bar (and its
// raised +). On an order's items (`onAddOthers`), Add other products is on its left; on a phone it's at the end of the
// items instead, and scrolls with them
export function StageFoot({
  count,
  itemsTotal,
  onNext,
  busy = false,
  missing,
  onAddOthers = null,
  onOrderItems = null,
}: {
  count: number;
  itemsTotal: number;
  onNext: () => void;
  busy?: boolean;
  missing: string | null;
  onAddOthers?: (() => void) | null;
  // other products on an order: back to its items, in the same place
  onOrderItems?: (() => void) | null;
}) {
  const side = onAddOthers ?? onOrderItems;
  const back = !onAddOthers && !!onOrderItems;
  return (
    <>
      {side && <AddOthersButton onClick={side} back={back} className="flex w-full sm:hidden" />}
      <div className="max-lg:sticky max-lg:bottom-[calc(4rem+1px+env(safe-area-inset-bottom))] max-lg:z-10 max-lg:-mx-1 max-lg:bg-ivory max-lg:px-1 max-lg:pb-6">
        <div className="flex gap-2">
          {side && (
            <AddOthersButton onClick={side} back={back} className="mt-2 hidden shrink-0 sm:flex" />
          )}
          <div className="min-w-0 flex-1">
            <ToCartButton count={count} itemsTotal={itemsTotal} onNext={onNext} busy={busy} />
          </div>
        </div>
        {missing && <FieldMessage className="mt-2">{missing}</FieldMessage>}
      </div>
    </>
  );
}
