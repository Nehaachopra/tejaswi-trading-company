"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { AlertPerson, AlertProduct, alertPacks as packs, ChangeAlert } from "~/components/ui/change-alert";
import { packLabel, titleCase } from "~/lib/format";

import { type Pack, type ProductGroup, productTitle } from "../../product/products/product-tile";

// an order changed while its sale or purchase was being filled in: what both forms' alerts share

// a product of the cart as an alert shows it, with its photo
export const shownProduct = ({ group, pack }: { group: ProductGroup; pack: Pack }) => ({
  names: {
    category: titleCase(group.categoryName),
    sub: titleCase(group.subCategoryName),
    brand: productTitle(group),
    pack: packLabel(pack.packSize, pack.packSizeCode, pack.packCount),
  },
  image: pack.imageUrl,
});

// an order's item as an alert shows it
type ShownItem = Pick<Pack, "packSize" | "packSizeCode" | "packCount"> & {
  category: string;
  subCategory: string;
  productId: string | null;
  title: string;
};
export const shownItem = (l: ShownItem) => ({
  names: {
    category: titleCase(l.category),
    sub: titleCase(l.subCategory),
    brand: l.productId ? titleCase(l.title) : "",
    pack: packLabel(l.packSize, l.packSizeCode, l.packCount),
  },
});

// an order's item added, or ordered in a larger quantity, and who did it
type Item = ShownItem & { id: string; subCategoryId: string | null; quantity: number };
type Order<L> = { lines: L[]; edits: { editId: string; byName: string }[] };
export type OrderMove<L extends Item = Item> = { item: L; why: "added" | "raised"; was: number; now: number; who: string | null };

// what `now` has more of than `was`; `left`: how many of an item are still to go out or come in (none: not told)
export function orderMovesOf<L extends Item>(was: Order<L>, now: Order<L>, left: (line: L) => number): OrderMove<L>[] {
  // who saved the edits that weren't there before
  const who =
    [...new Set(now.edits.filter((e) => !was.edits.some((x) => x.editId === e.editId)).map((e) => e.byName))].join(", ") || null;
  const same = (a: L, b: L) =>
    a.id === b.id ||
    (a.productId !== null
      ? a.productId === b.productId
      : b.productId === null &&
        a.subCategoryId === b.subCategoryId &&
        a.subCategory.toLowerCase() === b.subCategory.toLowerCase() &&
        a.packSize === b.packSize &&
        a.packSizeCode === b.packSizeCode &&
        a.packCount === b.packCount);
  const added = now.lines
    .filter((x) => left(x) > 0 && !was.lines.some((l) => same(l, x)))
    .map((x): OrderMove<L> => ({ item: x, why: "added", was: 0, now: x.quantity, who }));
  const raised = was.lines.flatMap((l): OrderMove<L>[] => {
    const kept = now.lines.find((x) => same(l, x));
    return kept && left(kept) > 0 && kept.quantity > l.quantity
      ? [{ item: kept, why: "raised", was: l.quantity, now: kept.quantity, who }]
      : [];
  });
  return [...added, ...raised];
}

// what there's more of on the order, as it was read again: each item added, or ordered in a larger
// quantity, under who did it. One: whether to add it to the cart. Several: a checkbox beside each, and whether to add
// those ticked. Yes opens the card of each, one after another, to pick its brand and godowns; No goes on to where Cart
// or Next was going
type MovesProps = {
  moves: OrderMove[];
  closeMoves: (add: string[]) => void;
  packOf: (productId: string) => { group: ProductGroup; pack: Pack } | null;
};
export function OrderMoves(props: MovesProps) {
  // (mounted afresh each time it asks: nothing ticked)
  return props.moves.length > 0 ? <MovesAsk {...props} /> : null;
}

function MovesAsk({ moves, closeMoves, packOf }: MovesProps) {
  const t = useTranslations("transactions.sale");
  const to = useTranslations("orders.parallel");
  const [ticked, setTicked] = useState<string[]>([]);
  // Yes tapped with none ticked
  const [tried, setTried] = useState(false);
  const several = moves.length > 1;
  const missing = several && tried && ticked.length === 0;
  const names = [...new Set(moves.map((m) => m.who))];
  return (
    <ChangeAlert
      heading={t(several ? "changed.order.which" : moves[0]!.why === "added" ? "changed.order.added" : "changed.order.raised")}
      question={t(several ? "changed.order.checkedAsk" : "changed.order.addAsk")}
      yes={{
        label: t("yes"),
        onClick: () => {
          if (several && ticked.length === 0) setTried(true);
          else closeMoves(several ? ticked : [moves[0]!.item.id]);
        },
      }}
      no={{ label: t("no"), onClick: () => closeMoves([]) }}
      error={missing ? t("changed.order.pickOne") : null}
    >
      {names.map((who) => (
        <AlertPerson key={who ?? ""} who={who ?? to("someone")}>
          {moves
            .filter((m) => m.who === who)
            .map(({ item, why, was, now }) => {
              const found = item.productId ? packOf(item.productId) : null;
              return (
                <AlertProduct
                  key={item.id}
                  {...(found ? shownProduct(found) : shownItem(item))}
                  rows={[
                    why === "added"
                      ? { label: to("addedItem"), now: packs(now) }
                      : { label: to("updatedQuantity"), was: packs(was), now: packs(now) },
                  ]}
                  checked={ticked.includes(item.id)}
                  onCheck={
                    several
                      ? (on) => setTicked((all) => (on ? [...all, item.id] : all.filter((id) => id !== item.id)))
                      : undefined
                  }
                  invalid={missing}
                />
              );
            })}
        </AlertPerson>
      ))}
    </ChangeAlert>
  );
}
