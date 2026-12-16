"use client";

import { FieldMessage } from "~/components/ui/field-message";

import { CartStage as SharedStage, CartTotal } from "../shared/cart-stage";
import { NextButton } from "../shared/entry-frame";
import { SaleCartCards } from "./cart-cards";
import { ProductDetailsCard } from "./product-details-card";
import { useSaleEntry } from "./state";

// a sale's cart stage, on the shared one: the discount (from an order: filled in with its share of the order's
// discount), then the transport, packing and loading charges
export function CartStage() {
  const {
    t,
    lines,
    itemsTotal,
    discount,
    setDiscount,
    transport,
    setTransport,
    packing,
    setPacking,
    loadingCharges,
    setLoadingCharges,
    grossTotal,
    roundOff,
  } = useSaleEntry();
  return (
    <SharedStage
      idPrefix="sale"
      flow
      cards={<SaleCartCards />}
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
    >
      <ProductDetailsCard />
    </SharedStage>
  );
}

// the cart stage's end: the total and Next, and what's still missing once it was tapped. Always in view while the cart
// and the amounts scroll: at the screen's bottom, on a phone above the bottom bar (and its raised +)
export function CartFoot() {
  const { t, total, next, checking, tried, complete, missingOf } = useSaleEntry();
  return (
    <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-col gap-2 rounded-b-2xl border-t border-chestnut/30 bg-ivory px-4 pb-4 pt-2.5 max-lg:bottom-[calc(4rem+1px+env(safe-area-inset-bottom))] max-lg:pb-6 sm:-mx-5 sm:-mb-5 sm:px-5">
      {/* (under the amounts, on the right half) */}
      <CartTotal
        label={t("edit.total")}
        total={total}
        className="sm:ml-auto sm:w-[calc(50%-1.5rem)]"
      />
      <NextButton onClick={() => void next()} busy={checking} />
      {tried && !complete.amount && (
        <FieldMessage className="mt-0">{missingOf("amount")}</FieldMessage>
      )}
    </div>
  );
}
