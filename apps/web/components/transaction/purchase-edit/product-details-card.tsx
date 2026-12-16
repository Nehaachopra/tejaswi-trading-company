"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { packLabel, rupees } from "~/lib/format";

import { type Pack, type ProductGroup, productTitle } from "../../product/products/product-tile";
import { CostChart } from "../order/new/cost-chart";
import { type PriceField, settleLine } from "../order/new/state";
import { MoneyBox } from "../shared/figures-table";
import { ProductDetailsCard as CardFrame } from "../shared/product-details-card";
import { type CostLine, usePurchaseEdit } from "./state";
import { parseAmount } from "~/lib/price";
import { AlertProduct, ChangeAlert } from "~/components/ui/change-alert";
import { shownProduct } from "../shared/order-moves";

const round2 = (v: number) => Math.round(v * 100) / 100;

// an edit's product details card, as a purchase's: what it cost on its last purchases; Basis | Current | New for Cost
// + GST (Current what it was bought at here), Quantity as bought (not to be
// changed), and Save. No bin, no godowns
export function ProductDetailsCard() {
  const { cardFor, packOf } = usePurchaseEdit();
  const found = cardFor ? packOf(cardFor) : null;
  if (!found) return null;
  // a fresh draft for each item opened
  return <CardBody key={found.pack.productId} group={found.group} pack={found.pack} />;
}

function CardBody({ group, pack }: { group: ProductGroup; pack: Pack }) {
  const { ts, lines, putLine, setCardFor, savedLine, sizeOf } = usePurchaseEdit();
  const t = useTranslations("orders");
  const tp = useTranslations("transactions.purchase");
  const [draft, setDraft] = useState<CostLine>(() =>
    lines.find((l) => l.productId === pack.productId)!,
  );
  const close = () => setCardFor(null);
  const name = `${productTitle(group)} ${packLabel(pack.packSize, pack.packSizeCode, pack.packCount)}`;
  const saved = savedLine(pack.productId);
  const size = sizeOf(pack.productId);

  // one of the costs typed: the other follows
  const setFigure = (field: PriceField, v: string) =>
    setDraft((d) => {
      const s = settleLine({ ...d, [field]: v, from: field, quantity: "1" }, size, saved.gstRate);
      return {
        productId: s.productId,
        unitGst: s.unitGst,
        price: s.price,
        priceGst: s.priceGst,
        from: s.from,
      };
    });
  // the figures: the pack's rate before GST, and the line's total at the quantity bought (its discount as saved)
  const rate = Math.round((Number(draft.price) || 0) * 100);
  const value = Math.max(0, rate * saved.quantity - Math.round(saved.discount * 100));
  const total = value + Math.round((value * saved.gstRate) / 100);
  // what a pack was bought at here, with GST
  const savedGst = round2(saved.rateBeforeGst * (1 + saved.gstRate / 100));
  // Save tapped with no cost: marked red, said under Save; ₹0: asked first whether it was a 100% discount
  const [tried, setTried] = useState(false);
  const typed = parseAmount(draft[draft.from]);
  const [askFree, setAskFree] = useState(false);

  function done(freeOk = false) {
    if (typed === null) return setTried(true);
    if (typed === 0 && !freeOk) return setAskFree(true);
    putLine(draft);
    close();
  }

  return (
    <CardFrame
      group={group}
      pack={pack}
      onClose={close}
      // what this pack size cost on its last purchases
      above={<CostChart productId={pack.productId} />}
      headings={{ basis: t("basis"), current: t("current"), new: t("new") }}
      rows={[
        {
          key: "price",
          label: t("costGst"),
          current: rupees(savedGst),
          // the cursor starts here whenever the card opens
          input: (
            <MoneyBox
              autoFocus
              invalid={tried && typed === null}
              value={draft.priceGst}
              maxDigits={7}
              onChange={(v) => setFigure("priceGst", v)}
              label={`${t("costGst")}: ${name}`}
            />
          ),
        },
        // how many were bought: stays
        {
          key: "quantity",
          label: t("quantity"),
          current: "",
          input: (
            <span className="tabular block pr-3.5 text-right text-base font-semibold">
              {saved.quantity.toLocaleString("en-IN")}
            </span>
          ),
        },
      ]}
      total={total}
      error={tried && typed === null ? tp("hintCost") : null}
      actionLabel={ts("saveLine")}
      onDone={() => done()}
      escapeOff={askFree}
    >
      {/* Save at ₹0: the alert asking whether it was a 100% discount (its heading, the product, the question, No | Yes);
          No puts New back to Current, what it was bought at here, and the card stays open */}
      {askFree && (
        <ChangeAlert
          heading={tp("freeTitle")}
          question={tp("freeAsk")}
          yes={{
            label: ts("yes"),
            onClick: () => {
              setAskFree(false);
              done(true);
            },
          }}
          no={{
            label: ts("no"),
            onClick: () => {
              setAskFree(false);
              setFigure("priceGst", String(savedGst));
            },
          }}
        >
          <AlertProduct {...shownProduct({ group, pack })} />
        </ChangeAlert>
      )}
    </CardFrame>
  );
}
