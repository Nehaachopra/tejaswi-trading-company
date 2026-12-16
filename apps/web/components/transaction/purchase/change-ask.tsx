"use client";

import { AlertProduct, alertPacks as packs, ChangeAlert } from "~/components/ui/change-alert";

import { OrderMoves, shownItem, shownProduct } from "../shared/order-moves";
import { usePurchaseEntry } from "./state";

// what changed while this was filled in, asked over whichever stage (Cart, the cart's Next or Save), as a sale's: a
// product of the cart made inactive (it can only come out). An arrival's: an item of the cart taken off the order (Yes takes it out, No buys it all the same), or the cart having
// more than the order still waits for (Yes opens it to bring it down, or takes it out with none left to come; No stays
// here: more than ordered can't be received). Then what was added to the order
export function ChangeAsk() {
  const { moves, closeMoves, packOf } = usePurchaseEntry();
  return (
    <>
      <CartAsk />
      <OrderMoves moves={moves} closeMoves={closeMoves} packOf={packOf} />
    </>
  );
}

function CartAsk() {
  const { t, ts, askingChange, answerChange, packOf } = usePurchaseEntry();
  if (!askingChange) return null;
  const { kind, members, item, was, now, yours, received } = askingChange;
  // some of it came meanwhile on another purchase: said as received, with how many have
  const came = kind === "past" && received > 0;
  const product = members.length === 1 || !item ? packOf(members[0]!) : null;
  const shown = product ? shownProduct(product) : item && shownItem(item);
  if (kind === "inactive")
    return (
      <ChangeAlert
        heading={ts("changed.inactive.title")}
        question={ts("changed.inactive.body")}
        yes={{ label: ts("changed.remove"), onClick: () => answerChange(true) }}
      >
        {shown && <AlertProduct {...shown} />}
      </ChangeAlert>
    );
  return (
    <ChangeAlert
      heading={
        kind === "dropped"
          ? ts("changed.order.removed")
          : came
            ? t(now > 0 ? "changed.receivedSome" : "changed.received")
            : ts("changed.order.cartMore")
      }
      question={ts(now > 0 ? "changed.reduceAsk" : "changed.removeAsk")}
      yes={{ label: ts("yes"), onClick: () => answerChange(true) }}
      no={{ label: ts("no"), onClick: () => answerChange(false) }}
    >
      {shown && (
        <AlertProduct
          {...shown}
          rows={[
            { label: ts("changed.cartQuantity"), now: packs(yours) },
            came
              ? { label: t("changed.receivedQuantity"), now: packs(received) }
              : { label: ts("changed.order.ordered"), was: packs(was), now: packs(now) },
            {
              label: ts(came ? "changed.over" : "changed.difference"),
              now: packs(yours - now),
              total: true,
            },
          ]}
        />
      )}
    </ChangeAlert>
  );
}
