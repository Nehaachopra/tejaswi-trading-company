"use client";

import { useRouter } from "next/navigation";

import { ConfirmDialog } from "~/components/ui/confirm-dialog";
import { packLabel, rupees, titleCase } from "~/lib/format";

import { PACK_TAG, ProductHead } from "../shared/product-details-card";
import { useSaleEntry } from "./state";

// an item of the cart that changed meanwhile, over whichever stage asked (Cart, the cart's Next or Save): the item as the
// product details card shows it, what changed, then the answers. Stock: Remove, or Change (its card opens); none
// free, or made inactive: only Remove. Price: Change, or Continue with the item's own.
// A dispatch: past what the order still waits for, as stock; not on the order any more: only Remove. One with only Remove
// can be closed; the others only by an answer
export function ChangeAsk() {
  const { t, askingChange, answerChange, kept } = useSaleEntry();
  if (!askingChange) return null;
  const { kind, was, now, yours, godown, product, productId, item } = askingChange;
  const n = (v: number) => v.toLocaleString("en-IN");
  const row = (label: string, value: React.ReactNode) => (
    <span className="tabular flex items-baseline justify-between gap-4">
      <span>{label}</span>
      {value}
    </span>
  );
  // a figure that changed: the old one struck through, the new one beside it
  const moved = (
    <span className="flex items-baseline gap-2">
      {was !== now && kind !== "godown" && <s className="opacity-60">{n(was)}</s>}
      <b>{n(now)}</b>
    </span>
  );
  const noneLeft = (kind === "stock" || kind === "order") && now === 0;

  // the answers: the left one (none when it can only come out), then the main one
  const [left, main] =
    kind === "price"
      ? (["change", "continue"] as const)
      : kept(productId)
        ? (["back", "change"] as const)
        : kind === "inactive" || kind === "dropped" || noneLeft
          ? ([null, "remove"] as const)
          : (["remove", "change"] as const);

  // what happened, and what to do
  const words =
    kind === "price"
      ? t("changed.price.ask", { yours: rupees(yours) })
      : kind === "inactive"
        ? t("changed.inactive.body")
        : kind === "dropped"
          ? t("changed.order.dropped")
          : kind === "order"
            ? t(noneLeft ? "changed.order.none" : "changed.order.body")
            : kind === "godown"
              ? t("changed.stock.godown", { godown: godown ?? "" })
              : t(noneLeft ? "changed.stock.none" : "changed.stock.body");

  return (
    <ConfirmDialog
      open
      // (one that can only come out: closed by its ✕ or a tap outside too, asked again next time)
      mustAnswer={left !== null}
      closeLabel={left === null ? t("close") : undefined}
      tone="plain"
      sideBySide
      title={t(`changed.${kind === "godown" ? "stock" : kind === "dropped" ? "order" : kind}.title`)}
      body={
        <div className="mt-2 flex flex-col gap-3 text-chestnut">
          {/* (an any-brand item of several brands: the item, with no photo) */}
          {item && (
            <>
              <span className={PACK_TAG}>{packLabel(item.packSize, item.packSizeCode, item.packCount)}</span>
              <div className="min-w-0">
                <p className="font-heading text-base font-bold leading-6">{t("anyBrand.name")}</p>
                <p className="truncate text-xs opacity-70">
                  {titleCase(item.category)} | {titleCase(item.subCategory)}
                </p>
              </div>
            </>
          )}
          {!item && product && (
            <>
              <span className={PACK_TAG}>
                {packLabel(product.pack.packSize, product.pack.packSizeCode, product.pack.packCount)}
              </span>
              <ProductHead top group={product.group} pack={product.pack} />
            </>
          )}
          {(kind === "stock" || kind === "godown" || kind === "order") && (
            <div className="flex flex-col gap-1">
              {row(
                kind === "godown" ? t("changed.stock.from", { godown: godown ?? "" }) : t("changed.stock.inCart"),
                <b>{n(yours)}</b>,
              )}
              {row(t(kind === "order" ? "changed.order.left" : "available"), moved)}
              <div className="mt-0.5 border-t border-chestnut/15 pt-1.5">
                {row(t("changed.difference"), <b>{n(yours - now)}</b>)}
              </div>
            </div>
          )}
          {kind === "price" && <p>{t("changed.price.body", { was: rupees(was), now: rupees(now) })}</p>}
          <p className="font-semibold">{words}</p>
        </div>
      }
      confirmLabel={t(`changed.${main}`)}
      cancelLabel={left && t(`changed.${left}`)}
      busy={false}
      onConfirm={() => answerChange(main)}
      onCancel={() => answerChange(left ?? "back")}
    />
  );
}

// the order a dispatch is on was completed or cancelled while it was filled in: nothing more can go on it
export function OrderClosedAsk() {
  const { t, order, askClosed, closeAskClosed } = useSaleEntry();
  const router = useRouter();
  if (!askClosed || !order) return null;
  return (
    <ConfirmDialog
      open
      mustAnswer
      tone="plain"
      sideBySide
      title={t("changed.closed.title", { status: askClosed })}
      body={t("changed.closed.body", { status: askClosed })}
      confirmLabel={t("changed.closed.see")}
      cancelLabel={t("changed.back")}
      busy={false}
      onConfirm={() => router.push(`/order/sale/${order.id}`)}
      onCancel={closeAskClosed}
    />
  );
}

// what changed on a dispatch's order, as it was read again: each item added, ordered in a larger quantity, taken off, or all
// sent by someone else. Continue goes on to where Cart or Next was going. With something more to send, See items goes to
// the order's items first; otherwise ✕ stays
export function OrderMoves() {
  const { t, moves, canSeeItems, closeMoves } = useSaleEntry();
  return (
    <ConfirmDialog
      open={moves.length > 0}
      mustAnswer={canSeeItems}
      tone="plain"
      sideBySide
      title={t("changed.order.title")}
      closeLabel={canSeeItems ? undefined : t("close")}
      body={
        <div className="mt-2 flex flex-col gap-3 text-chestnut">
          <p>{t("changed.gone.body")}</p>
          <ul className="flex flex-col">
            {moves.map(({ item, why, was, now }) => (
              <li key={item.id} className="flex flex-col gap-1 border-t border-chestnut/15 py-2.5">
                <span className="flex items-start justify-between gap-3">
                  <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">
                    {item.productId ? titleCase(item.title) : t("anyBrand.name")}
                  </span>
                  <span className={PACK_TAG}>{packLabel(item.packSize, item.packSizeCode, item.packCount)}</span>
                </span>
                <span className="text-xs opacity-70">
                  {titleCase(item.category)} | {titleCase(item.subCategory)}
                </span>
                <span className="text-xs font-semibold">
                  {t(`changed.gone.${why}`, { was: was.toLocaleString("en-IN"), now: now.toLocaleString("en-IN") })}
                </span>
              </li>
            ))}
          </ul>
        </div>
      }
      confirmLabel={t("changed.continue")}
      cancelLabel={canSeeItems ? t("changed.gone.see") : null}
      busy={false}
      onConfirm={() => closeMoves("on")}
      onCancel={() => closeMoves(canSeeItems ? "items" : "stay")}
    />
  );
}
