"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { AlertPerson, AlertProduct, alertPacks as packs, ChangeAlert } from "~/components/ui/change-alert";
import { toast } from "~/components/ui/toast";
import { packLabel, rupees, titleCase } from "~/lib/format";

import { type Pack, type ProductGroup, productTitle } from "../../product/products/product-tile";
import { useSaleEntry } from "./state";

// a product of the cart as an alert shows it, with its photo
const shownProduct = ({ group, pack }: { group: ProductGroup; pack: Pack }) => ({
  names: {
    category: titleCase(group.categoryName),
    sub: titleCase(group.subCategoryName),
    brand: productTitle(group),
    pack: packLabel(pack.packSize, pack.packSizeCode, pack.packCount),
  },
  image: pack.imageUrl,
});

// an order's item as an alert shows it
type OrderItem = Pick<
  NonNullable<ReturnType<typeof useSaleEntry>["order"]>["lines"][number],
  "category" | "subCategory" | "productId" | "title" | "packSize" | "packSizeCode" | "packCount"
>;
const shownItem = (l: OrderItem) => ({
  names: {
    category: titleCase(l.category),
    sub: titleCase(l.subCategory),
    brand: l.productId ? titleCase(l.title) : "",
    pack: packLabel(l.packSize, l.packSizeCode, l.packCount),
  },
});

// an item of the cart that changed meanwhile, over whichever stage asked (Cart, the cart's Next or Save). Its price: the
// item as the product details card shows it, its price and the new one, and whether to update it (Yes), or keep the
// item's own (No). Anything else is its own popup
export function ChangeAsk() {
  const { t, askingChange, answerChange } = useSaleEntry();
  if (!askingChange) return null;
  const { kind, now, yours, product } = askingChange;
  if (kind === "inactive") return <InactiveAsk />;
  if (kind !== "price") return <TooManyAsk />;
  return (
    <ChangeAlert
      heading={t("changed.price.title")}
      question={t("changed.price.ask")}
      yes={{
        label: t("yes"),
        onClick: () => {
          answerChange("update");
          toast.success(t("changed.price.updated"));
        },
      }}
      no={{ label: t("no"), onClick: () => answerChange("continue") }}
    >
      {product && <AlertProduct {...shownProduct(product)} rows={[{ label: t("priceGst"), was: rupees(yours), now: rupees(now) }]} />}
    </ChangeAlert>
  );
}

// an item made inactive meanwhile: it can only come out
function InactiveAsk() {
  const { t, askingChange, answerChange } = useSaleEntry();
  if (!askingChange) return null;
  const { product } = askingChange;
  return (
    <ChangeAlert
      heading={t("changed.inactive.title")}
      question={t("changed.inactive.body")}
      yes={{ label: t("changed.remove"), onClick: () => answerChange("remove") }}
    >
      {product && <AlertProduct {...shownProduct(product)} />}
    </ChangeAlert>
  );
}

// the cart has more of an item than there is. The item, how many each has and the difference; then, than its order waits
// for (or it's off the order, or all sent by someone else): whether to reduce it (its card opens, the quantity to be
// typed again) or take it out, and No sells it all the same. Than is in stock, or than a godown it's placed in holds:
// only Remove, which takes the excess out. A count's item can't come out: with none of it, it's only told
function TooManyAsk() {
  const { t, askingChange, answerChange, kept } = useSaleEntry();
  if (!askingChange) return null;
  const { kind, was, now, yours, godown, office, sent, ordered = 0, product, productId, item } = askingChange;
  const place = { godown: godown ?? "", kind: office ? "office" : "godown" };
  const onOrder = kind === "order" || kind === "dropped";
  // an order's item some of which has gone out: "more than ordered" only when the cart is past all that was ordered
  const partGone = kind === "order" && ordered > now;
  // said as dispatched by someone else, with how many they did (asked again later: all that has gone out on the order)
  const dispatched =
    (kind === "stock" && !!sent) ||
    (kind === "order" && (!!sent || (partGone && yours <= ordered) || now === 0));
  const gone = sent || ordered - now;
  const title =
    kind === "dropped"
      ? t("changed.order.removed")
      : kind === "godown"
        ? t("changed.stock.godown", place)
        : dispatched
          ? t(now > 0 ? "changed.order.sentSome" : "changed.order.sent")
          : kind === "order"
            ? t("changed.order.cartMore")
            : t(now > 0 ? "changed.stock.cartMore" : "changed.stock.none");
  const shown = item ? shownItem(item) : product && shownProduct(product);
  // a count's item, with none to sell
  const stuck = !onOrder && now === 0 && kept(productId);
  const rows = [
    { label: t(kind === "godown" ? "changed.stock.needed" : "changed.cartQuantity"), now: packs(yours) },
    kind === "godown"
      ? { label: t("changed.stock.available"), now: packs(now) }
      : dispatched
        ? { label: t("changed.order.gone"), now: packs(gone) }
        : {
            label: t(kind === "stock" ? "changed.stock.available" : partGone ? "leftToPlace" : "changed.order.ordered"),
            was: packs(was),
            now: packs(now),
          },
    { label: t(dispatched ? "changed.over" : "changed.difference"), now: packs(yours - now), total: true },
  ];
  return (
    <ChangeAlert
      heading={title}
      question={stuck ? null : t(!onOrder ? "changed.excess" : now > 0 ? "changed.reduceAsk" : "changed.removeAsk")}
      yes={{
        label: t(onOrder ? "yes" : stuck ? "changed.ok" : "changed.remove"),
        onClick: () => {
          if (onOrder) answerChange(now > 0 ? "change" : "remove");
          else if (stuck) answerChange("back");
          else if (answerChange("excess")) toast.success(t("changed.excessOut"));
        },
      }}
      no={onOrder ? { label: t("no"), onClick: () => answerChange("continue") } : null}
    >
      {shown && <AlertProduct {...shown} rows={rows} />}
    </ChangeAlert>
  );
}

// what the customer wants more of on a dispatch's order, as it was read again: each item added, or ordered in a larger
// quantity, under who did it. One: whether to add it to the cart. Several: a checkbox beside each, and whether to add
// those ticked. Yes opens the card of each, one after another, to pick its brand and godowns; No goes on to where Cart
// or Next was going
export function OrderMoves() {
  const { moves } = useSaleEntry();
  // (mounted afresh each time it asks: nothing ticked)
  return moves.length > 0 ? <MovesAsk /> : null;
}

function MovesAsk() {
  const { t, moves, closeMoves, packOf } = useSaleEntry();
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
