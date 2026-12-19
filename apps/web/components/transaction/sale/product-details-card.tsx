"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useState } from "react";

import { packLabel, rupees } from "~/lib/format";
import { asField, parseAmount } from "~/lib/price";
import { cn } from "~/lib/utils";
import { ConfirmDialog } from "~/components/ui/confirm-dialog";
import { AlertProduct, ChangeAlert } from "~/components/ui/change-alert";

import { type Pack, type ProductGroup, productTitle } from "../../product/products/product-tile";
import { MoneyBox } from "../shared/figures-table";
import { QuantityBox } from "../shared/pack-parts";
import { BeforeCountAsk } from "../shared/before-count-ask";
import { lockedPart } from "../shared/locked-godowns";
import { shownProduct } from "../shared/order-moves";
import { ProductDetailsCard as CardFrame } from "../shared/product-details-card";
import { AnyBrandCard } from "./any-brand-card";
import { type CartLine, type Choosing, lineFigures, placedOf, useSaleEntry } from "./state";

const round2 = (v: number) => Math.round(v * 100) / 100;

// a sale's product details card, on the shared one: Basis | Current | New for Price + GST and Quantity (from an
// order, Ordered with ⌄ for what's left of it), the godowns the packs leave from, and Add to cart (or Save; the bin takes it
// out). The New prices start from the saved ones. Below cost, Add asks first
export function ProductDetailsCard() {
  const { cardFor, packOf, productOf, choosing, setChoosing } = useSaleEntry();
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
  const found = cardFor ? packOf(productOf(cardFor)) : null;
  if (!found) return null;
  // a fresh draft for each pack size opened
  return (
    <CardBody
      key={cardFor}
      group={found.group}
      pack={found.pack}
      fromCart={cardFor !== found.pack.productId}
    />
  );
}

// `brand`: a brand of an any-brand item, added to that item's popup and not the cart: how many the order still needs, what was
// chosen of it, and the way back there
type BrandPick = {
  saved: CartLine | undefined;
  put: (line: CartLine) => void;
  remove: () => void;
  back: () => void;
};

// `fromCart`: opened from its cart row while it's in only for an any-brand item (its own item's card opens it afresh)
function CardBody({
  group,
  pack,
  brand,
  fromCart = false,
}: {
  group: ProductGroup;
  pack: Pack;
  brand?: BrandPick;
  fromCart?: boolean;
}) {
  const {
    t,
    lines,
    putLine,
    removeLine,
    setCardFor,
    freeOf,
    orderPrice,
    order,
    godownsOf,
    countCap,
    isEarly,
    markEarly,
    askFor,
    setAskFor,
    emptyFor,
    setEmptyFor,
    anyPart,
    ownPart,
    freeForAny,
    askFreeFor,
    setChainFree,
  } = useSaleEntry();
  // a count's sale: this is the counted item, never more than the shortage left, all from the counted godown
  const counted = countCap?.productId === pack.productId ? countCap : null;
  // a dispatch on a sale order: this pack's line on the order (how many were ordered, how many have gone out), while
  // the order still waits for some of it
  const onOrder = brand ? null : (order?.lines.find((l) => l.productId === pack.productId) ?? null);
  const ordered = onOrder && onOrder.quantity > onOrder.delivered ? onOrder : null;
  // what of it is in the cart already: all of it, changed here as one quantity. A brand of an any-brand item: only its
  // part for that item, the packs going for its own item (`other`) not there to take
  const inCart = lines.find((l) => l.productId === pack.productId);
  const saved = brand ? brand.saved : inCart && (fromCart || ownPart(inCart)) ? inCart : undefined;
  const other = brand && inCart ? ownPart(inCart) : null;
  // how many of it the cart sends for an any-brand item
  const forAny = (!brand && inCart && Number(anyPart(inCart)?.quantity)) || 0;
  const free = brand ? freeForAny(pack) : freeOf(pack);
  // a pack its order still waits for starts from the price it was ordered at
  // what the order still waits for of it
  const orderedLeft = ordered ? Math.max(0, ordered.quantity - ordered.delivered) : 0;
  // (otherwise from the saved price, filled in the New box), and, from an order, from the quantity still to go on it,
  // as much as there is to take
  // (a saved one's godowns: no part more than its godown holds now, the rest to be placed again)
  const withinHeld = (l: CartLine): CartLine => ({
    ...l,
    godowns: Object.fromEntries(
      Object.entries(l.godowns).map(([id, v]) => {
        const holds = godownsOf(pack.productId).find((g) => g.godownId === id)?.held ?? 0;
        return [id, String(Math.min(Number(v) || 0, holds))];
      }),
    ),
  });
  const [draft, setDraft] = useState<CartLine>(
    () =>
      (saved &&
        (emptyFor === pack.productId
          ? { ...saved, quantity: "", godowns: {}, any: undefined }
          : withinHeld(saved))) ?? {
        productId: pack.productId,
        newPrice:
          inCart?.newPrice ||
          orderPrice(pack) ||
          (pack.priceAfterGst != null ? asField(pack.priceAfterGst) : ""),
        quantity: orderedLeft > 0 ? String(Math.max(0, Math.min(orderedLeft + forAny, free))) : "",
        godowns: {},
      },
  );
  const close = () => (brand ? brand.back() : setCardFor(null));
  const name = `${productTitle(group)} ${packLabel(pack.packSize, pack.packSizeCode, pack.packCount)}`;
  const gst = pack.gstPercent ?? 0;
  const list = pack.priceAfterGst ?? 0;

  // the figures: the price it sells at, its rate before GST, the quantity and what's placed in godowns
  // (only what's typed in New: an emptied box is no price, never the saved one)
  const typed = parseAmount(draft.newPrice);
  const price = typed ?? 0;
  const quantity = Number(draft.quantity) || 0;
  // what's free to sell, never more than the godowns not being counted hold (or said to have left one before its
  // count began) (a count's: its shortage left)
  const spots = godownsOf(pack.productId).map((g) => ({
    ...g,
    held: Math.max(0, g.held - (Number(other?.godowns[g.godownId]) || 0)),
  }));
  const early = (godownId: string) => isEarly(pack.productId, godownId);
  const unlocked = spots.reduce((a, g) => a + (g.counting && !early(g.godownId) ? 0 : g.held), 0);
  // (more than the order waits for may go: asked at Cart, Next and Save)
  const available = counted ? Math.min(free, counted.quantity) : Math.min(free, unlocked);
  // a godown with packs placed in it starts being counted: the quantity and every godown's share are reset, and this
  // says why under Quantity till a new quantity is typed or that godown's count ends (after No to the question below)
  const [resetFor, setResetFor] = useState<{ godownId: string; text: string } | null>(null);
  const resetNote =
    resetFor &&
    godownsOf(pack.productId).some((g) => g.godownId === resetFor.godownId && g.counting)
      ? resetFor.text
      : null;
  const placed = placedOf(draft);
  const { rate, total } = lineFigures(price, quantity, gst);
  // a new price below what a pack costs us can't be saved
  const belowCost =
    pack.weightedAverageCost != null && rate < Math.round(pack.weightedAverageCost * 100);
  // (₹0 typed is a price: asked at Add whether it goes free)
  const ok = typed !== null && quantity >= 1 && quantity <= available && placed === quantity;
  // below cost: Add asks first whether to sell it that low (a pack's cost with GST, to set against the price)
  const [askBelow, setAskBelow] = useState(false);
  // ₹0: Add asks first whether to give it free (instead of the loss question)
  const [askFree, setAskFree] = useState(() => askFreeFor === pack.productId);
  // (opened by Next for an item at ₹0 not yet answered: asked at once)
  const fromNext = askFreeFor === pack.productId;
  const costGst = round2((pack.weightedAverageCost ?? 0) * (1 + gst / 100));
  // Add tapped with something missing: what's missing is marked red, and said under Add
  const [tried, setTried] = useState(false);
  const bad = {
    price: typed === null,
    quantity: quantity < 1 || quantity > available,
    godowns: quantity >= 1 && placed !== quantity,
  };
  const error = !tried
    ? null
    : bad.price
      ? t("hintPrice")
      : quantity < 1
        ? t("hintQuantity")
        : quantity > available
          ? t("onlyAvailable", { n: available.toLocaleString("en-IN") })
          : bad.godowns
            ? t("hintGodowns")
            : null;

  // packs placed in a godown being counted now, not yet said to have left before its count began: asked over the card
  // (at once when Next or Save opened it for this)
  const lockedHere = lockedPart(draft.godowns, spots, early);
  const [asking, setAsking] = useState(askFor === pack.productId);
  useEffect(() => {
    if (askFor === pack.productId) setAskFor(null);
  }, [askFor, pack.productId, setAskFor]);
  useEffect(() => {
    if (emptyFor === pack.productId) setEmptyFor(null);
  }, [emptyFor, pack.productId, setEmptyFor]);

  function done(sellBelow = false) {
    if (lockedHere) {
      setAsking(true);
      return;
    }
    if (!ok) {
      setTried(true);
      return;
    }
    // free: asked first
    if (price === 0 && !sellBelow) {
      setAskFree(true);
      return;
    }
    // below cost: asked first
    if (belowCost && !sellBelow) {
      setAskBelow(true);
      return;
    }
    // only the godowns with something leaving them
    (brand?.put ?? putLine)({
      ...draft,
      belowCostOk: belowCost,
      freeOk: price === 0,
      godowns: Object.fromEntries(
        Object.entries(draft.godowns).filter(([, v]) => (Number(v) || 0) > 0),
      ),
    });
    close();
  }

  // from an order: whether how many were ordered shows under Left to dispatch
  const [leftOpen, setLeftOpen] = useState(false);
  // how many this sale sends: − and + around the number
  const quantityBox = (
    // the cursor starts here when the card opens
    <QuantityBox
      autoFocus
      value={draft.quantity}
      max={available}
      min={1}
      label={`${t("quantity")}: ${name}`}
      invalid={tried && bad.quantity}
      note={resetNote}
      // a new quantity clears the godowns, to be placed again (a count's: all of it from the counted godown)
      onChange={(v) => {
        setResetFor(null);
        setDraft((d) =>
          d.quantity === v
            ? d
            : { ...d, quantity: v, godowns: counted ? { [counted.godownId]: v } : {} },
        );
      }}
    />
  );
  return (
    <CardFrame
      group={group}
      pack={pack}
      onClose={close}
      onRemove={
        saved && !counted ? () => (brand ? brand.remove() : removeLine(pack.productId)) : undefined
      }
      removeLabel={t(brand ? "remove" : "removeFromCart")}
      headings={{ basis: t("basis"), current: t("current"), new: t("new") }}
      rows={[
        // no saved price: what a pack costs us with GST, to price above it (first)
        ...(pack.priceAfterGst == null && pack.weightedAverageCost != null
          ? [{ key: "cost", label: t("costGst"), current: rupees(costGst), input: <span /> }]
          : []),
        // the pack's price with GST
        {
          key: "price",
          label: t("priceGst"),
          current: pack.priceAfterGst != null ? rupees(list) : "–",
          input: (
            <MoneyBox
              value={draft.newPrice}
              invalid={tried && bad.price}
              maxDigits={7}
              label={`${t("priceGst")}: ${name}`}
              onChange={(v) => {
                setDraft((d) => ({ ...d, newPrice: v }));
              }}
            />
          ),
        },
        // from an order: Ordered, how many it ordered beside the box (it starts at what's still to go); once some
        // have gone out, Left to dispatch, its ⌄ showing how many were ordered
        ...(ordered
          ? [
              {
                key: "ordered",
                label:
                  ordered.delivered > 0 ? (
                    <button
                      type="button"
                      onClick={() => setLeftOpen((o) => !o)}
                      aria-expanded={leftOpen}
                      className="flex items-center gap-1 text-left"
                    >
                      {t("leftToPlace")}
                      <ChevronDown
                        className={cn(
                          "size-4 shrink-0 transition-transform",
                          leftOpen && "rotate-180",
                        )}
                        aria-hidden
                      />
                    </button>
                  ) : (
                    t("ordered")
                  ),
                current: orderedLeft.toLocaleString("en-IN"),
                input: quantityBox,
              },
              ...(ordered.delivered > 0 && leftOpen
                ? [
                    {
                      key: "all",
                      label: t("ordered"),
                      current: ordered.quantity.toLocaleString("en-IN"),
                      input: <span />,
                    },
                  ]
                : []),
            ]
          : // what's free to sell, and how many
            [
              {
                key: "quantity",
                label: t("quantity"),
                current: available.toLocaleString("en-IN"),
                input: quantityBox,
              },
            ]),
      ]}
      // the godowns the packs leave from (none gives more than it holds); a count's: the counted godown, not asked
      godowns={
        counted
          ? undefined
          : {
              spots,
              quantity,
              parts: draft.godowns,
              onPart: (godownId, v) =>
                setDraft((d) => ({ ...d, godowns: { ...d.godowns, [godownId]: v } })),
              way: "out",
              // the godown beside the bar, filling away from it
              door: true,
              capAtHeld: true,
              invalid: tried && bad.godowns,
            }
      }
      total={total}
      error={error}
      actionLabel={saved ? t("saveLine") : t(brand ? "add" : "addToCart")}
      onDone={() => done()}
      // (not while a question is open over it: Escape answers that one)
      escapeOff={askBelow || asking}
    >
      {/* packs in a godown being counted now: had they left it before counting began? Yes keeps them (the sale says
          so); No starts the quantity and godowns again */}
      {lockedHere && (
        <BeforeCountAsk
          open={asking}
          godown={lockedHere.name}
          office={lockedHere.office}
          group={group}
          pack={pack}
          packs={Number(draft.godowns[lockedHere.godownId]) || 0}
          way="out"
          onYes={() => {
            markEarly(pack.productId, lockedHere.godownId);
            setAsking(false);
          }}
          onNo={() => {
            setDraft((d) => ({ ...d, quantity: "", godowns: {} }));
            setResetFor({
              godownId: lockedHere.godownId,
              text: t("countingReset", {
                godown: lockedHere.name,
                kind: lockedHere.office ? "office" : "godown",
              }),
            });
            setAsking(false);
          }}
        />
      )}
      {/* Add to cart below cost: asked whether to sell it that low */}
      <ConfirmDialog
        open={askBelow}
        // No on the left, Yes on the right
        tone="danger"
        title={t("sellBelowTitle")}
        // the price and a pack's cost (both with GST), then on its own line the question with the loss on all the packs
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
      {/* Add to cart at ₹0: the alert asking whether to sell it free (its heading, the question, No | Yes) */}
      {askFree && (
        <ChangeAlert
          heading={t("sellFreeTitle")}
          question={t("sellFreeAsk")}
          yes={{
            label: t("yes"),
            onClick: () => {
              setAskFree(false);
              // (from Next: the next item at ₹0 not yet answered opens once this closes)
              if (fromNext) setChainFree(true);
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
                newPrice: pack.priceAfterGst != null ? asField(pack.priceAfterGst) : "",
              }));
            },
          }}
        >
          <AlertProduct {...shownProduct({ group, pack })} />
        </ChangeAlert>
      )}
    </CardFrame>
  );
}
