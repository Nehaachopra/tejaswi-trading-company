"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useState } from "react";

import { packLabel, rupees } from "~/lib/format";
import { asField } from "~/lib/price";
import { cn } from "~/lib/utils";
import { ConfirmDialog } from "~/components/ui/confirm-dialog";

import { type Pack, type ProductGroup, productTitle } from "../../product/products/product-tile";
import { MoneyBox } from "../shared/figures-table";
import { QuantityBox } from "../shared/pack-parts";
import { BeforeCountAsk } from "../shared/before-count-ask";
import { lockedPart } from "../shared/locked-godowns";
import { ProductDetailsCard as CardFrame } from "../shared/product-details-card";
import { AnyBrandCard } from "./any-brand-card";
import { MoreAsk } from "./more-ask";
import { type CartLine, type Choosing, lineFigures, placedOf, priceOf, useSaleEntry } from "./state";

const round2 = (v: number) => Math.round(v * 100) / 100;

// a sale's product details card, on the shared one: Basis | Current | New for Price + GST and Quantity (from an
// order, Ordered with ⌄ for what's free), the godowns the packs leave from, and Add to cart (or Save; the bin takes it
// out). The New prices start from the saved ones. Below cost, Add asks first
export function ProductDetailsCard() {
  const { cardFor, packOf, productOf, choosing, setChoosing, order, itemLeft } = useSaleEntry();
  // an order's item of any brand: its own popup, and in its place the card of the brand being added or changed there
  if (choosing) {
    const brand = choosing.brandFor ? packOf(choosing.brandFor) : null;
    if (!brand) return <AnyBrandCard key={choosing.lineId} />;
    const id = brand.pack.productId;
    const others = choosing.lines.filter((l) => l.productId !== id);
    const taken = others.reduce((a, l) => a + (Number(l.quantity) || 0), 0);
    const item = order?.lines.find((l) => l.id === choosing.lineId);
    const change = (next: (c: Choosing) => Choosing) => setChoosing((c) => c && next(c));
    return (
      <CardBody
        key={id}
        group={brand.group}
        pack={brand.pack}
        brand={{
          item,
          needed: item ? itemLeft(item) : 0,
          taken,
          moreOk: choosing.moreOk,
          onMoreOk: (moreOk) => change((c) => ({ ...c, moreOk })),
          saved: choosing.lines.find((l) => l.productId === id),
          put: (line) =>
            change((c) => ({
              ...c,
              lines: c.lines.some((l) => l.productId === id)
                ? c.lines.map((l) => (l.productId === id ? line : l))
                : [...c.lines, line],
            })),
          remove: () => change((c) => ({ ...c, lines: c.lines.filter((l) => l.productId !== id) })),
          back: () => change((c) => ({ ...c, brandFor: null })),
        }}
      />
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
  // the any-brand item on the order
  item: NonNullable<ReturnType<typeof useSaleEntry>["order"]>["lines"][number] | undefined;
  // how many the order still needs of any brand, how many the other brands chosen send, and the total last said yes to
  // past it
  needed: number;
  taken: number;
  moreOk: number;
  onMoreOk: (total: number) => void;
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
  const { t, lines, putLine, removeLine, setCardFor, freeOf, orderPrice, order, godownsOf, countCap, isEarly, markEarly, askFor, setAskFor, anyPart, ownPart, anyLineOf, itemLeft, freeForAny } =
    useSaleEntry();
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
  const [draft, setDraft] = useState<CartLine>(
    () =>
      saved ?? {
        productId: pack.productId,
        newPrice:
          inCart?.newPrice || orderPrice(pack) || (pack.priceAfterGst != null ? asField(pack.priceAfterGst) : ""),
        quantity: orderedLeft > 0 ? String(Math.min(orderedLeft + forAny, free)) : "",
        godowns: {},
      },
  );
  const close = () => (brand ? brand.back() : setCardFor(null));
  const name = `${productTitle(group)} ${packLabel(pack.packSize, pack.packSizeCode, pack.packCount)}`;
  const gst = pack.gstPercent ?? 0;
  const list = pack.priceAfterGst ?? 0;

  // the figures: the price it sells at, its rate before GST, the quantity and what's placed in godowns
  const price = priceOf(draft, pack);
  const quantity = Number(draft.quantity) || 0;
  // what's free to sell, never more than the godowns not being counted hold (or said to have left one before its
  // count began) (a count's: its shortage left)
  const spots = godownsOf(pack.productId).map((g) => ({
    ...g,
    held: Math.max(0, g.held - (Number(other?.godowns[g.godownId]) || 0)),
  }));
  const early = (godownId: string) => isEarly(pack.productId, godownId);
  const unlocked = spots.reduce((a, g) => a + (g.counting && !early(g.godownId) ? 0 : g.held), 0);
  const available = counted ? Math.min(free, counted.quantity) : Math.min(free, unlocked);
  // Quantity's Current: what's available, or for a brand of an any-brand item what the order still needs when that's fewer
  // (more can still be added, up to what's available)
  const currentQuantity = brand ? Math.min(available, Math.max(0, brand.needed - brand.taken)) : available;
  // a godown with packs placed in it starts being counted: the quantity and every godown's share are reset, and this
  // says why under Quantity till a new quantity is typed or that godown's count ends (after No to the question below)
  const [resetFor, setResetFor] = useState<{ godownId: string; text: string } | null>(null);
  const resetNote =
    resetFor && godownsOf(pack.productId).some((g) => g.godownId === resetFor.godownId && g.counting) ? resetFor.text : null;
  const placed = placedOf(draft);
  const { rate, total } = lineFigures(price, quantity, gst);
  // a new price below what a pack costs us can't be saved
  const belowCost =
    pack.weightedAverageCost != null && rate < Math.round(pack.weightedAverageCost * 100);
  const ok = price > 0 && quantity >= 1 && quantity <= available && placed === quantity;
  // below cost: Add asks first whether to sell it that low (a pack's cost with GST, to set against the price)
  const [askBelow, setAskBelow] = useState(false);
  const costGst = round2((pack.weightedAverageCost ?? 0) * (1 + gst / 100));
  // Add tapped with something missing: what's missing is marked red, and said under Add
  const [tried, setTried] = useState(false);
  const bad = { price: price <= 0, quantity: quantity < 1 || quantity > available, godowns: quantity >= 1 && placed !== quantity };
  const error = !tried
    ? null
    : bad.price
      ? t("hintPrice")
      : quantity < 1
        ? t("hintQuantity")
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

  // more than the order still waits for (any brand: all its brands together): asked when Godowns is tapped, or on Add,
  // not again for the same number. `askMore`: what goes on after Yes
  const [askMore, setAskMore] = useState<{ then: () => void } | null>(null);
  const [moreOk, setMoreOk] = useState(Number(saved?.quantity) || (forAny > 0 ? orderedLeft + forAny : 0));
  const sending = quantity + (brand?.taken ?? 0);
  // (one sent for an any-brand item too: with what that item still needs past its other brands)
  const anyItem = forAny > 0 ? anyLineOf(pack.productId) : null;
  const roomForAny = anyItem
    ? Math.max(
        0,
        itemLeft(anyItem) -
          lines.reduce(
            (a, l) =>
              a +
              (l !== inCart && anyLineOf(l.productId)?.id === anyItem.id
                ? Number(anyPart(l)?.quantity) || 0
                : 0),
            0,
          ),
      )
    : 0;
  const asked = brand ? brand.item : ordered;
  const needed = brand ? brand.needed : orderedLeft + roomForAny;
  const tooMany =
    !!asked &&
    quantity >= 1 &&
    quantity <= available &&
    sending > needed &&
    sending !== (brand ? brand.moreOk : moreOk);

  function done(sellBelow = false, more = false) {
    if (lockedHere) {
      setAsking(true);
      return;
    }
    if (tooMany && !more) {
      setAskMore({ then: () => done(false, true) });
      return;
    }
    if (!ok) {
      setTried(true);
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
      godowns: Object.fromEntries(
        Object.entries(draft.godowns).filter(([, v]) => (Number(v) || 0) > 0),
      ),
    });
    close();
  }

  // from an order: whether the stock rows under Ordered show
  const [stockOpen, setStockOpen] = useState(false);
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
        setDraft((d) => (d.quantity === v ? d : { ...d, quantity: v, godowns: counted ? { [counted.godownId]: v } : {} }));
      }}
    />
  );
  return (
    <CardFrame
      group={group}
      pack={pack}
      onClose={close}
      backLabel={brand ? t("anyBrand.back") : undefined}
      onRemove={saved && !counted ? () => (brand ? brand.remove() : removeLine(pack.productId)) : undefined}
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
        // from an order: Ordered, how many it ordered beside the box (it starts at what's still to go); its ⌄ shows
        // what's free to sell (and, once some have gone out, how many it still waits for)
        ...(ordered
          ? [
              {
                key: "ordered",
                label: (
                  <button type="button" onClick={() => setStockOpen((o) => !o)} aria-expanded={stockOpen} className="flex items-center gap-1 text-left">
                    {t("ordered")}
                    <ChevronDown className={cn("size-4 shrink-0 transition-transform", stockOpen && "rotate-180")} aria-hidden />
                  </button>
                ),
                current: ordered.quantity.toLocaleString("en-IN"),
                input: quantityBox,
              },
              ...(stockOpen
                ? [
                    ...(ordered.delivered > 0
                      ? [{ key: "left", label: t("leftToPlace"), current: orderedLeft.toLocaleString("en-IN"), input: <span /> }]
                      : []),
                    { key: "available", label: t("quantity"), current: available.toLocaleString("en-IN"), input: <span /> },
                  ]
                : []),
            ]
          : // what's free to sell, and how many
            [
              {
                key: "quantity",
                label: t("quantity"),
                current: currentQuantity.toLocaleString("en-IN"),
                input: quantityBox,
              },
            ]),
      ]}
      // the godowns the packs leave from (none gives more than it holds); a count's: the counted godown, not asked
      godowns={counted ? undefined : {
        spots,
        quantity,
        parts: draft.godowns,
        onPart: (godownId, v) => setDraft((d) => ({ ...d, godowns: { ...d.godowns, [godownId]: v } })),
        leftLabel: t("leftToPlace"),
        capAtHeld: true,
        invalid: tried && bad.godowns,
      }}
      total={total}
      error={error}
      actionLabel={saved ? t("saveLine") : t(brand ? "add" : "addToCart")}
      onDone={() => done()}
      // (not while a question is open over it: Escape answers that one)
      escapeOff={askBelow || asking || askMore !== null}
      beforeGodowns={(open) => (tooMany ? setAskMore({ then: open }) : open())}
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
            setResetFor({ godownId: lockedHere.godownId, text: t("countingReset", { godown: lockedHere.name, kind: lockedHere.office ? "office" : "godown" }) });
            setAsking(false);
          }}
        />
      )}
      {/* more than the order still waits for */}
      {asked && (
        <MoreAsk
          open={askMore !== null}
          item={asked}
          product={brand ? null : { group, pack }}
          left={needed}
          quantity={sending}
          onYes={() => {
            (brand?.onMoreOk ?? setMoreOk)(sending);
            setAskMore(null);
            askMore?.then();
          }}
          onNo={() => setAskMore(null)}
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
            <p className="mt-2 font-semibold text-chestnut">{t("sellBelowAsk", { loss: rupees(round2(costGst - price)) })}</p>
          </>
        }
        confirmLabel={t("yes")}
        cancelLabel={t("no")}
        busy={false}
        onConfirm={() => {
          setAskBelow(false);
          done(true, true);
        }}
        onCancel={() => setAskBelow(false)}
      />
    </CardFrame>
  );
}
