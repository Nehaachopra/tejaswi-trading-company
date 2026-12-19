"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { AlertProduct, ChangeAlert } from "~/components/ui/change-alert";
import { FieldMessage, useNudge } from "~/components/ui/field-message";
import { packLabel, rupees } from "~/lib/format";
import { parseAmount, unitsIn } from "~/lib/price";

import { type Pack, type ProductGroup, productTitle } from "../../product/products/product-tile";
import { CostChart } from "../order/new/cost-chart";
import { QuantityBox } from "../order/new/quantity-box";
import { emptyLine, lineFigures, type PriceField, settleLine } from "../order/new/state";
import { MoneyBox } from "../shared/figures-table";
import { BeforeCountAsk } from "../shared/before-count-ask";
import { lockedPart } from "../shared/locked-godowns";
import { shownProduct } from "../shared/order-moves";
import { ProductDetailsCard as CardFrame } from "../shared/product-details-card";
import { AnyBrandCard } from "./any-brand-card";
import { type CartLine, type Choosing, placedOf, usePurchaseEntry } from "./state";

// a purchase's product details card, on the shared one (as a purchase order's): what it cost on its last purchases; Basis |
// Current | New for Cost per unit, Cost + GST (each fills the other) and Quantity (Current: what's in stock now; an
// item its order waits for: the order's costs as Current, and Ordered); the godowns the
// packs go into; Add to cart (or Save; the bin takes one already in the cart out)
export function ProductDetailsCard() {
  const { cardFor, packOf, choosing, setChoosing } = usePurchaseEntry();
  // an order's item of any brand: its own popup, staying open, and over it the card of the brand being added or changed there
  if (choosing) {
    const brand = choosing.brandFor ? packOf(choosing.brandFor) : null;
    const id = brand?.pack.productId;
    const change = (next: (c: Choosing) => Choosing) => setChoosing((c) => c && next(c));
    return (
      <>
        <AnyBrandCard key={choosing.lineId} />
        {brand && id && (
          <CardBody
            key={id}
            group={brand.group}
            pack={brand.pack}
            brand={{
              saved: choosing.lines.find((l) => l.productId === id),
              put: (line) =>
                change((c) => ({
                  ...c,
                  lines: c.lines.some((l) => l.productId === id)
                    ? c.lines.map((l) => (l.productId === id ? line : l))
                    : [...c.lines, line],
                })),
              remove: () =>
                change((c) => ({ ...c, lines: c.lines.filter((l) => l.productId !== id) })),
              back: () => change((c) => ({ ...c, brandFor: null })),
            }}
          />
        )}
      </>
    );
  }
  const found = cardFor ? packOf(cardFor) : null;
  if (!found) return null;
  // a fresh draft for each pack size opened
  return <CardBody key={found.pack.productId} group={found.group} pack={found.pack} />;
}

// `brand`: a brand of an any-brand item, added to that item's popup and not the cart: what was added of it there, and the
// way back
type BrandPick = {
  saved: CartLine | undefined;
  put: (line: CartLine) => void;
  remove: () => void;
  back: () => void;
};

function CardBody({ group, pack, brand }: { group: ProductGroup; pack: Pack; brand?: BrandPick }) {
  const {
    ts,
    lines,
    putLine,
    removeLine,
    setCardFor,
    orderLine,
    orderLeft,
    orderCost,
    spotsOf,
    isNew,
    countCap,
    isEarly,
    markEarly,
    askFor,
    setAskFor,
    askFreeFor,
    setChainFree,
    weightedCostGst,
    billSeedOf,
  } = usePurchaseEntry();
  // a count's purchase: this is the counted item, never more than the excess left, all into the counted godown
  const counted = countCap?.productId === pack.productId ? countCap : null;
  const t = useTranslations("orders");
  const tp = useTranslations("transactions.purchase");
  const saved = brand ? brand.saved : lines.find((l) => l.productId === pack.productId);
  // an arrival on a purchase order: how many of it the order still waits for (never more can come on it)
  const left = orderLeft(pack.productId);
  const ordered = orderLine(pack.productId);
  const onOrder = left > 0 ? ordered : null;
  // a new line starts with the quantity and costs empty; one its order waits for starts from the cost it was ordered at (an older
  // order's; orders have no price now)
  // (its quantity still empty: how many came is typed)
  const [draft, setDraft] = useState<CartLine>(
    () =>
      saved ??
      // (a bill's item from Auto fill: the bill's price and quantity)
      billSeedOf(pack.productId) ??
      (left > 0
        ? {
            ...settleLine(
              {
                ...emptyLine(pack.productId),
                priceGst: orderCost(pack.productId),
                from: "priceGst",
              },
              unitsIn(pack),
              pack.gstPercent,
            ),
            quantity: "",
            godowns: {},
          }
        : {
            // nothing to start from: New starts at Current (what a pack costs now, with GST), when there's one
            ...(weightedCostGst(pack) !== null
              ? settleLine(
                  {
                    ...emptyLine(pack.productId),
                    priceGst: String(weightedCostGst(pack)),
                    from: "priceGst",
                  },
                  unitsIn(pack),
                  pack.gstPercent,
                )
              : emptyLine(pack.productId)),
            quantity: "",
            godowns: {},
          }),
  );
  // typed past what the order still waits for: cut to it, and it says so (until changed again)
  const cutQty = useNudge();
  // what's in stock now, in every godown together (Quantity's Current)
  const inStock = spotsOf(pack.productId).reduce((a, g) => a + g.held, 0);
  const close = () => (brand ? brand.back() : setCardFor(null));
  const name = `${productTitle(group)} ${packLabel(pack.packSize, pack.packSizeCode, pack.packCount)}`;

  // one of the costs typed: the others follow
  const setFigure = (field: PriceField, v: string) =>
    setDraft((d) => ({
      ...d,
      ...settleLine({ ...d, [field]: v, from: field }, unitsIn(pack), pack.gstPercent),
    }));
  const quantity = Number(draft.quantity) || 0;
  const placed = placedOf(draft);
  const { total } = lineFigures(draft, unitsIn(pack), pack.gstPercent);
  // a price typed (₹0 is got free, asked at Add)
  const costOk = parseAmount(draft[draft.from]) !== null;
  const free = costOk && (parseAmount(draft[draft.from]) ?? 0) === 0;
  // ₹0: Add asks first whether it came free (opened by Next for an item at ₹0 not yet answered: asked at once)
  const [askFree, setAskFree] = useState(() => askFreeFor === pack.productId);
  const fromNext = askFreeFor === pack.productId;
  // (more than the order waits for now: it changed, or more came, since this went in the cart)
  const past = ordered !== null && quantity > left;
  const ok = costOk && quantity >= 1 && !past && placed === quantity;
  // Add tapped with something missing: what's missing is marked red, and said under Add
  const [tried, setTried] = useState(false);
  const bad = {
    cost: !costOk,
    quantity: quantity < 1 || past,
    godowns: quantity >= 1 && placed !== quantity,
  };
  const error = !tried
    ? null
    : bad.cost
      ? tp("hintCost")
      : past
        ? tp("orderCap", { n: left.toLocaleString("en-IN") })
        : bad.quantity
          ? ts("hintQuantity")
          : bad.godowns
            ? tp("hintGodowns")
            : null;

  // packs placed in a godown being counted now, not yet said to have been unloaded before its count began: asked over
  // the card on Add (at once when Next or Save opened it for this); No clears that godown's share, saying why under the
  // godowns
  const spots = spotsOf(pack.productId);
  const lockedHere = counted
    ? null
    : lockedPart(draft.godowns, spots, (g) => isEarly(pack.productId, g));
  const [asking, setAsking] = useState(askFor === pack.productId);
  const [cleared, setCleared] = useState<{ godownId: string; text: string } | null>(null);
  // (gone once that godown's count ends)
  const clearedNote =
    cleared && spots.some((g) => g.godownId === cleared.godownId && g.counting)
      ? cleared.text
      : null;
  useEffect(() => {
    if (askFor === pack.productId) setAskFor(null);
  }, [askFor, pack.productId, setAskFor]);

  function done(freeOk = false) {
    if (lockedHere) {
      setAsking(true);
      return;
    }
    if (!ok) {
      setTried(true);
      return;
    }
    // free: asked first
    if (free && !freeOk) {
      setAskFree(true);
      return;
    }
    // only the godowns with something going into them
    (brand?.put ?? putLine)({
      ...draft,
      freeOk: free,
      godowns: Object.fromEntries(
        Object.entries(draft.godowns).filter(([, v]) => (Number(v) || 0) > 0),
      ),
    });
    close();
  }

  // how many come: − and + around the number (from an order, never past what it still waits for, saying so when cut)
  const quantityBox = (
    <div className="flex flex-col gap-1.5">
      <QuantityBox
        value={draft.quantity}
        max={counted ? counted.quantity : left > 0 ? left : undefined}
        onChange={(v, cut) => {
          if (cut && !counted) cutQty.nudge();
          // (a count's: all of it into the counted godown)
          setDraft((d) =>
            d.quantity === v
              ? d
              : { ...d, quantity: v, godowns: counted ? { [counted.godownId]: v } : {} },
          );
        }}
        name={name}
        invalid={tried && bad.quantity}
      />
      {cutQty.shown > 0 && (
        <FieldMessage key={cutQty.shown} tone="warning" className="mt-0">
          {tp("orderCap", { n: left.toLocaleString("en-IN") })}
        </FieldMessage>
      )}
    </div>
  );

  return (
    <CardFrame
      group={group}
      pack={pack}
      onClose={close}
      onRemove={
        saved && !counted ? () => (brand ? brand.remove() : removeLine(pack.productId)) : undefined
      }
      removeLabel={ts(brand ? "remove" : "removeFromCart")}
      // what this pack size cost on its last purchases (a new product: none yet)
      above={<CostChart productId={isNew(pack.productId) ? null : pack.productId} />}
      // Basis | Current | New: Current the order's costs (on an arrival) and what's in stock now
      headings={{ basis: t("basis"), current: t("current"), new: t("new") }}
      rows={[
        {
          key: "price",
          label: t("costGst"),
          // what one pack costs now: its weighted average cost with GST (– before any was bought)
          current: weightedCostGst(pack) !== null ? rupees(weightedCostGst(pack)!) : "–",
          // the cursor starts here whenever the card opens
          input: (
            <MoneyBox
              autoFocus
              invalid={tried && bad.cost}
              value={draft.priceGst}
              maxDigits={7}
              onChange={(v) => setFigure("priceGst", v)}
              label={t("costGst")}
            />
          ),
        },
        // from an order: Ordered, how many it still waits for (as its tile shows) beside the box. Otherwise Quantity,
        // with what's in stock now
        onOrder
          ? {
              key: "ordered",
              label: ts("ordered"),
              current: left.toLocaleString("en-IN"),
              input: quantityBox,
            }
          : {
              key: "quantity",
              label: t("quantity"),
              current: inStock.toLocaleString("en-IN"),
              input: quantityBox,
            },
      ]}
      // the godowns the packs go into; a count's: the counted godown, not asked
      godowns={
        counted
          ? undefined
          : {
              spots,
              quantity,
              parts: draft.godowns,
              onPart: (godownId, v) => {
                setCleared(null);
                setDraft((d) => ({ ...d, godowns: { ...d.godowns, [godownId]: v } }));
              },
              way: "in",
              // the godown beside the bar, filling into it
              door: true,
              invalid: tried && bad.godowns,
              note: clearedNote,
            }
      }
      total={total}
      error={error}
      actionLabel={saved ? ts("saveLine") : ts(brand ? "add" : "addToCart")}
      onDone={() => done()}
      // (not while a question is open over it: Escape answers that)
      escapeOff={asking || askFree}
    >
      {/* Add at ₹0: the alert asking whether it came free (its heading, the question, No | Yes) */}
      {askFree && (
        <ChangeAlert
          heading={tp("freeTitle")}
          question={tp("freeAsk")}
          yes={{
            label: ts("yes"),
            onClick: () => {
              setAskFree(false);
              // (from Next: the next item at ₹0 not yet answered opens once this closes)
              if (fromNext) setChainFree(true);
              done(true);
            },
          }}
          no={{
            label: ts("no"),
            // No: New goes back to Current (empty before any was bought), and the card stays open
            onClick: () => {
              setAskFree(false);
              const now = weightedCostGst(pack);
              setDraft((d) => ({
                ...d,
                ...settleLine(
                  { ...d, priceGst: now !== null ? String(now) : "", from: "priceGst" },
                  unitsIn(pack),
                  pack.gstPercent,
                ),
              }));
            },
          }}
        >
          <AlertProduct {...shownProduct({ group, pack })} />
        </ChangeAlert>
      )}
      {/* packs placed in a godown being counted now: had they been unloaded into it before counting began? Yes keeps
          them (the purchase says so); No clears that godown's share */}
      {lockedHere && (
        <BeforeCountAsk
          open={asking}
          godown={lockedHere.name}
          office={lockedHere.office}
          group={group}
          pack={pack}
          packs={Number(draft.godowns[lockedHere.godownId]) || 0}
          way="in"
          onYes={() => {
            markEarly(pack.productId, lockedHere.godownId);
            setAsking(false);
          }}
          onNo={() => {
            setDraft((d) => ({ ...d, godowns: { ...d.godowns, [lockedHere.godownId]: "" } }));
            setCleared({
              godownId: lockedHere.godownId,
              text: ts("countingCleared", {
                godown: lockedHere.name,
                kind: lockedHere.office ? "office" : "godown",
              }),
            });
            setAsking(false);
          }}
        />
      )}
    </CardFrame>
  );
}
