"use client";

import { useTranslations } from "next-intl";

import { ConfirmDialog } from "~/components/ui/confirm-dialog";
import { toast } from "~/components/ui/toast";
import { packLabel, rupees, titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";

import { productTitle } from "../../product/products/product-tile";
import { ItemName, Packs, WhatChanged } from "../shared/item-change";
import { PACK_TAG, ProductHead } from "../shared/product-details-card";
import { useSaleEntry } from "./state";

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
    <ConfirmDialog
      open
      mustAnswer
      tone="plain"
      sideBySide
      title={t("changed.price.title")}
      body={
        <div className="mt-2 flex flex-col gap-3 text-chestnut">
          {product && (
            <>
              <span className={PACK_TAG}>
                {packLabel(product.pack.packSize, product.pack.packSizeCode, product.pack.packCount)}
              </span>
              <ProductHead top group={product.group} pack={product.pack} />
            </>
          )}
          <span className="tabular flex items-baseline justify-between gap-4">
            <span>{t("priceGst")}</span>
            <span className="flex items-baseline gap-2">
              <s className="opacity-60">{rupees(yours)}</s>
              <b>{rupees(now)}</b>
            </span>
          </span>
          <p className="font-semibold">{t("changed.price.ask")}</p>
        </div>
      }
      confirmLabel={t("yes")}
      cancelLabel={t("no")}
      busy={false}
      onConfirm={() => {
        answerChange("update");
        toast.success(t("changed.price.updated"));
      }}
      onCancel={() => answerChange("continue")}
    />
  );
}

// a product of the cart as the popups name it
type Product = NonNullable<NonNullable<ReturnType<typeof useSaleEntry>["askingChange"]>["product"]>;
const productNames = ({ group, pack }: Product) => ({
  category: titleCase(group.categoryName),
  sub: titleCase(group.subCategoryName),
  brand: productTitle(group),
  pack: packLabel(pack.packSize, pack.packSizeCode, pack.packCount),
});

// an item made inactive meanwhile: it can only come out
function InactiveAsk() {
  const { t, askingChange, answerChange } = useSaleEntry();
  if (!askingChange) return null;
  const { product } = askingChange;
  return (
    <ConfirmDialog
      open
      mustAnswer
      tone="plain"
      title={t("changed.inactive.title")}
      body={
        <div className="mt-2 flex flex-col gap-4">
          {product && <ItemName names={productNames(product)} />}
          <p className="font-semibold">{t("changed.inactive.body")}</p>
        </div>
      }
      confirmLabel={t("changed.remove")}
      cancelLabel={null}
      busy={false}
      onConfirm={() => answerChange("remove")}
      onCancel={() => {}}
    />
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
  const names = item ? nameOf(item) : product && productNames(product);
  // a count's item, with none to sell
  const stuck = !onOrder && now === 0 && kept(productId);
  const rows = [
    {
      label: kind === "godown" ? t("changed.stock.needed") : t("changed.cartQuantity"),
      was: null,
      now: yours,
    },
    kind === "godown"
      ? { label: t("changed.stock.available"), was: null, now }
      : dispatched
        ? { label: t("changed.order.gone"), was: null, now: gone }
        : { label: t(kind === "stock" ? "changed.stock.available" : partGone ? "leftToPlace" : "changed.order.ordered"), was, now },
    { label: t(dispatched ? "changed.over" : "changed.difference"), was: null, now: yours - now },
  ];
  return (
    <ConfirmDialog
      open
      mustAnswer
      tone="plain"
      sideBySide
      title={title}
      body={
        <div className="mt-2 flex flex-col gap-4">
          {names && <ItemName names={names} />}
          <div className="flex flex-col gap-1">
            {rows.map((r, i) => (
              <span
                key={r.label}
                className={cn("flex items-baseline justify-between gap-4", i === 2 && "mt-0.5 border-t border-chestnut/15 pt-1.5")}
              >
                <span>{r.label}</span>
                <Packs was={r.was} now={r.now} />
              </span>
            ))}
          </div>
          {!stuck && (
            <p className="font-semibold">
              {t(!onOrder ? "changed.excess" : now > 0 ? "changed.reduceAsk" : "changed.removeAsk")}
            </p>
          )}
        </div>
      }
      confirmLabel={t(onOrder ? "yes" : stuck ? "changed.ok" : "changed.remove")}
      cancelLabel={onOrder ? t("no") : null}
      busy={false}
      onConfirm={() => {
        if (onOrder) answerChange(now > 0 ? "change" : "remove");
        else if (stuck) answerChange("back");
        else if (answerChange("excess")) toast.success(t("changed.excessOut"));
      }}
      onCancel={() => answerChange("continue")}
    />
  );
}

// an order's item as the popups name it
const nameOf = (l: {
  category: string;
  subCategory: string;
  productId: string | null;
  title: string;
  packSize: number;
  packSizeCode: "KGS" | "LTR" | "BOX" | "PCS";
  packCount: number;
}) => ({
  category: titleCase(l.category),
  sub: titleCase(l.subCategory),
  brand: l.productId ? titleCase(l.title) : "",
  pack: packLabel(l.packSize, l.packSizeCode, l.packCount),
});

// what the customer wants more of on a dispatch's order, as it was read again: each item added, or ordered in a larger
// quantity, with who did it, and whether to add it (Yes goes to the order's items, No on to where Cart or Next was going)
export function OrderMoves() {
  const { t, moves, closeMoves } = useSaleEntry();
  const to = useTranslations("orders");
  return (
    <ConfirmDialog
      open={moves.length > 0}
      mustAnswer
      tone="plain"
      sideBySide
      title={t("changed.order.added")}
      body={
        <div className="mt-2 flex flex-col gap-4">
          {moves.map(({ item, why, was, now, who }) => (
            <div key={item.id} className="flex flex-col gap-2.5 border-t border-chestnut/15 pt-4 first:border-t-0 first:pt-0">
              <ItemName names={nameOf(item)} />
              <div className="rounded-control border border-chestnut/25 px-3.5 py-3">
                <WhatChanged
                  who={who ?? to("parallel.someone")}
                  was={why === "added" ? null : was}
                  now={now}
                />
              </div>
            </div>
          ))}
          <p className="font-semibold">{t("changed.order.moreAsk")}</p>
        </div>
      }
      confirmLabel={t("yes")}
      cancelLabel={t("no")}
      busy={false}
      onConfirm={() => closeMoves("items")}
      onCancel={() => closeMoves("on")}
    />
  );
}
