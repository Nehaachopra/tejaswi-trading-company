"use client";

import { CartProductCards } from "../shared/cart-product-cards";
import { CartStage as SharedStage } from "../shared/cart-stage";
import { ProductDetailsCard } from "./product-details-card";
import { useSaleEdit } from "./state";

// (an edit keeps every item: no bin)
const keep = () => {};

// an edit's cart stage, on the shared one: the sale's cart cards (no bin: every item stays) whose tap opens the product
// details card to change the price; the discount and charges, typed as a sale's (something come back on it: as saved,
// plain figures)
export function CartStage() {
  const {
    t,
    sale,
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
    transport,
    setTransport,
    packing,
    setPacking,
    loadingCharges,
    setLoadingCharges,
    grossTotal,
    amountsLocked,
  } = useSaleEdit();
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
      idPrefix="sale-edit"
      cards={
        <CartProductCards
          rows={rows}
          onOpen={setCardFor}
          onRemove={keep}
          // (an edit keeps every item: no bin)
          kept={() => true}
          // refunded, or its replacement still to come: as it was, saying why
          lockedReason={(id) => {
            const why = sale.lockedLines.find((l) => l.productId === id)?.why;
            return why
              ? t(why === "refunded" ? "edit.lockedRefunded" : "edit.lockedPending")
              : null;
          }}
        />
      }
      count={lines.length}
      itemsTotal={itemsTotal}
      discount={discount}
      setDiscount={setDiscount}
      discountMax={grossTotal}
      charges={[
        { key: "transport", label: t("transport"), value: transport, set: setTransport },
        { key: "packing", label: t("packing"), value: packing, set: setPacking },
        {
          key: "loading",
          label: t("loadingCharges"),
          value: loadingCharges,
          set: setLoadingCharges,
        },
      ]}
      roundOff={roundOff}
      total={total}
      totalLabel={t("edit.total")}
      locked={amountsLocked}
    >
      <ProductDetailsCard />
    </SharedStage>
  );
}
