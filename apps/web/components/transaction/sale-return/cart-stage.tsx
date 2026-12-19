"use client";

import { useTranslations } from "next-intl";

import { rupees } from "~/lib/format";

import { CartProductCards } from "../shared/cart-product-cards";
import { CartStage as SharedStage } from "../shared/cart-stage";
import { ProductDetailsCard } from "./product-details-card";
import { useReturnEntry } from "./state";

// shown, not typed: the return keeps the sale's discount and charges
const keep = () => {};

// a return's cart stage, on the shared one, as a sale's: every item of the sale that can still come back as the sale's
// own cart cards (no bin), its rate and how many, the old quantity struck off once some are coming back with what's
// left beside it, and its Mode once Replace or Refund is chosen; the pen opens the product details card to say how
// many come back. On the right what comes back: Items, Amount, the cash discount it gives back (when the smaller bill
// can't carry all of it), and the return's total
export function CartStage() {
  const { t, sale, packOf, saleLine, lineOf, figures, total, chosen, setCardFor } =
    useReturnEntry();
  const ts = useTranslations("transactions.sale");
  // a card for each item that can still come back (its product's pack size, as a sale's cart row)
  const rows = sale.lines
    .filter((l) => l.canReturn > 0)
    .flatMap((l) => {
      const found = packOf(l.productId);
      return found
        ? [
            {
              rowId: l.productId,
              group: found.group,
              pack: found.pack,
              rate: l.rate,
              quantity: l.canReturn,
            },
          ]
        : [];
    });
  return (
    <SharedStage
      idPrefix="sale-return"
      cards={
        <CartProductCards
          rows={rows}
          onOpen={setCardFor}
          onRemove={keep}
          // (a sale's item stays on the return's list: no bin)
          kept={() => true}
          // the rate, then how many: once some come back, the old quantity struck off and what's left after it
          detailRows={(id) => {
            const left = saleLine(id).canReturn;
            const back = Number(lineOf(id).quantity) || 0;
            const settle = lineOf(id).settle;
            return [
              { key: "rate", label: ts("rate"), value: rupees(saleLine(id).rate) },
              {
                key: "quantity",
                label: ts("quantity"),
                value:
                  back > 0 ? (
                    <>
                      <s className="mr-1.5 font-normal opacity-60">
                        {left.toLocaleString("en-IN")}
                      </s>
                      {(left - back).toLocaleString("en-IN")}
                    </>
                  ) : (
                    left.toLocaleString("en-IN")
                  ),
              },
              // Mode, only once Replace or Refund is chosen
              ...(back > 0 && settle
                ? [{ key: "settle", label: t("modeLabel"), value: t(`settle.${settle}`) }]
                : []),
            ];
          }}
        />
      }
      count={rows.length}
      itemCount={chosen}
      itemsTotal={figures.itemsTotal / 100}
      discount={figures.discount > 0 ? String(figures.discount / 100) : ""}
      setDiscount={keep}
      discountMax={0}
      total={total}
      totalLabel={ts("edit.total")}
      locked
    >
      <ProductDetailsCard />
    </SharedStage>
  );
}
