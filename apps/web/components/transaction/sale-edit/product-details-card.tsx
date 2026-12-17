"use client";

import { useState } from "react";

import { AlertProduct, ChangeAlert } from "~/components/ui/change-alert";
import { ConfirmDialog } from "~/components/ui/confirm-dialog";
import { packLabel, rupees } from "~/lib/format";
import { asField, parseAmount } from "~/lib/price";

import { type Pack, type ProductGroup, productTitle } from "../../product/products/product-tile";
import { lineFigures } from "../sale/state";
import { MoneyBox } from "../shared/figures-table";
import { shownProduct } from "../shared/order-moves";
import { ProductDetailsCard as CardFrame } from "../shared/product-details-card";
import { type PriceLine, useSaleEdit } from "./state";

const round2 = (v: number) => Math.round(v * 100) / 100;

// an edit's product details card, on the shared one: Basis | Current | New for Price + GST (the New
// price starts at what it sold at), Quantity as sold (not to be changed), and Save. No bin, no godowns. Below cost,
// Save asks first
export function ProductDetailsCard() {
  const { cardFor, packOf } = useSaleEdit();
  const found = cardFor ? packOf(cardFor) : null;
  if (!found) return null;
  // a fresh draft for each item opened
  return <CardBody key={found.pack.productId} group={found.group} pack={found.pack} />;
}

function CardBody({ group, pack }: { group: ProductGroup; pack: Pack }) {
  const { t, lines, putPrice, setCardFor, savedLine } = useSaleEdit();
  const [draft, setDraft] = useState<PriceLine>(() =>
    lines.find((l) => l.productId === pack.productId)!,
  );
  const close = () => setCardFor(null);
  const name = `${productTitle(group)} ${packLabel(pack.packSize, pack.packSizeCode, pack.packCount)}`;
  // (the GST % it was sold at)
  const gst = savedLine(pack.productId).gstRate;
  const list = pack.priceAfterGst ?? 0;

  // the figures: the price, its rate before GST, and the line's total at the quantity sold
  const quantity = savedLine(pack.productId).quantity;
  const typed = parseAmount(draft.price);
  const price = typed ?? 0;
  const { rate, total } = lineFigures(price, quantity, gst);
  const belowCost =
    pack.weightedAverageCost != null && rate < Math.round(pack.weightedAverageCost * 100);
  const costGst = round2((pack.weightedAverageCost ?? 0) * (1 + gst / 100));
  // Save tapped with no price: marked red, said under Save; below cost: asked first
  const [tried, setTried] = useState(false);
  const [askBelow, setAskBelow] = useState(false);
  // ₹0: Save asks first whether to give it free (instead of the loss question)
  const [askFree, setAskFree] = useState(false);

  function done(sellBelow = false) {
    if (typed === null) {
      setTried(true);
      return;
    }
    // free: asked first
    if (price === 0 && !sellBelow) {
      setAskFree(true);
      return;
    }
    if (belowCost && !sellBelow) {
      setAskBelow(true);
      return;
    }
    putPrice({ ...draft, belowCostOk: belowCost });
    close();
  }

  return (
    <CardFrame
      group={group}
      pack={pack}
      onClose={close}
      headings={{ basis: t("basis"), current: t("current"), new: t("new") }}
      rows={[
        // the pack's price with GST (the cursor starts here)
        {
          key: "price",
          label: t("priceGst"),
          current: pack.priceAfterGst != null ? rupees(list) : "–",
          input: (
            <MoneyBox
              autoFocus
              value={draft.price}
              invalid={tried && typed === null}
              maxDigits={7}
              label={`${t("priceGst")}: ${name}`}
              onChange={(v) => {
                setDraft((d) => ({ ...d, price: v }));
              }}
            />
          ),
        },
        // how many were sold: stays
        {
          key: "quantity",
          label: t("quantity"),
          current: "",
          input: (
            <span className="tabular block pr-3.5 text-right text-base font-semibold">
              {quantity.toLocaleString("en-IN")}
            </span>
          ),
        },
      ]}
      total={total}
      error={tried && typed === null ? t("hintPrice") : null}
      actionLabel={t("saveLine")}
      onDone={() => done()}
      // (not while the below-cost question is open: Escape answers that one)
      escapeOff={askBelow || askFree}
    >
      {/* Save at ₹0: the alert asking whether to give it free (its heading, the question, No | Yes) */}
      {askFree && (
        <ChangeAlert
          heading={t("sellFreeTitle")}
          question={t("sellFreeAsk")}
          yes={{
            label: t("yes"),
            onClick: () => {
              setAskFree(false);
              done(true);
            },
          }}
          // No: New goes back to Current, the saved price (empty with none), and the card stays open
          no={{
            label: t("no"),
            onClick: () => {
              setAskFree(false);
              setDraft((d) => ({
                ...d,
                price: pack.priceAfterGst != null ? asField(pack.priceAfterGst) : "",
              }));
            },
          }}
        >
          <AlertProduct {...shownProduct({ group, pack })} />
        </ChangeAlert>
      )}
      {/* below cost: asked whether to sell it that low */}
      <ConfirmDialog
        open={askBelow}
        tone="danger"
        title={t("sellBelowTitle")}
        body={
          <>
            <p>{t("sellBelowFact", { price: rupees(price), cost: rupees(costGst) })}</p>
            <p className="mt-2 font-semibold text-chestnut">
              {t("sellBelowAsk", { loss: rupees(round2(costGst - price)) })}
            </p>
          </>
        }
        confirmLabel={t("yes")}
        cancelLabel={t("no")}
        busy={false}
        onConfirm={() => {
          setAskBelow(false);
          done(true);
        }}
        onCancel={() => setAskBelow(false)}
      />
    </CardFrame>
  );
}
