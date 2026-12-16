"use client";

import { CartProductCards } from "../shared/cart-product-cards";
import { CartStage as SharedStage } from "../shared/cart-stage";
import { ProductDetailsCard } from "./product-details-card";
import { usePurchaseEdit } from "./state";

// (an edit keeps every item: no bin)
const keep = () => {};

// an edit's cart stage, as an edited sale's: the purchase's cart cards (no bin: every item stays) whose tap opens the
// product details card to change the cost; the discount and charges, typed as a purchase's (a return made on it: as
// saved, plain figures)
export function CartStage() {
  const {
    t,
    te,
    ts,
    purchase,
    lines,
    figures,
    packOf,
    savedLine,
    itemsTotal,
    roundOff,
    total,
    setCardFor,
    discount,
    setDiscount,
    freight,
    setFreight,
    packing,
    setPacking,
    loadingCharges,
    setLoadingCharges,
    otherCharges,
    setOtherCharges,
    grossTotal,
    amountsLocked,
  } = usePurchaseEdit();
  // a card for each item, as the purchase's and sale's carts show them: its rate before GST and quantity as sold
  const rows = lines.flatMap((l, i) => {
    const found = packOf(l.productId);
    return found
      ? [
          {
            rowId: l.productId,
            group: found.group,
            pack: found.pack,
            rate: figures[i]!.rate / 100,
            quantity: savedLine(l.productId).quantity,
          },
        ]
      : [];
  });
  return (
    <SharedStage
      idPrefix="purchase-edit"
      cards={
        <CartProductCards
          rows={rows}
          onOpen={setCardFor}
          onRemove={keep}
          // (an edit keeps every item: no bin)
          kept={() => true}
          // refunded, or its replacement still to come: as it was, saying why
          lockedReason={(id) => {
            const why = purchase.lockedLines.find((l) => l.productId === id)?.why;
            return why ? te(why === "refunded" ? "lockedRefunded" : "lockedPending") : null;
          }}
        />
      }
      count={lines.length}
      itemsTotal={itemsTotal}
      discount={discount}
      setDiscount={setDiscount}
      discountMax={grossTotal}
      charges={[
        { key: "freight", label: t("freight"), value: freight, set: setFreight },
        { key: "packing", label: ts("packing"), value: packing, set: setPacking },
        {
          key: "loading",
          label: ts("loadingCharges"),
          value: loadingCharges,
          set: setLoadingCharges,
        },
        { key: "other", label: t("otherCharges"), value: otherCharges, set: setOtherCharges },
      ]}
      roundOff={roundOff}
      total={total}
      totalLabel={te("total")}
      locked={amountsLocked}
    >
      <ProductDetailsCard />
    </SharedStage>
  );
}
