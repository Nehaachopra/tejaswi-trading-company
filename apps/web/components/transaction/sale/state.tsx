"use client";

import type { BankMode, RouterInputs } from "@repo/trpc/client";
import { useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { createContext, useContext, useEffect, useRef, useState } from "react";

import { bankNameIn } from "~/lib/bank-names";
import { packLabel, rupees } from "~/lib/format";
import { asField, parseAmount } from "~/lib/price";
import { useLeaveGuard } from "~/lib/use-leave-guard";
import { useCustomerBalance, useSaleData } from "~/providers/sale";
import { useSaveReturn } from "~/providers/sale-return";
import { useCountLine } from "~/providers/stock-count";

import { indiaDay } from "../../account/balance";

import {
  addressProblems,
  blank as blankAddress,
  type AddressDraft,
  draftInput as partyInput,
  draftOk as partyOk,
  emptyAddress,
  emptyDraft as emptyParty,
  type PartyDraft,
} from "../../account/party/party-fields";
import { type HeldPartyEdit } from "../../account/party/party-sheet";
import { asBalanceParts, balanceNowOf, balanceSeen } from "../shared/balance-moved";
import { type StateCode } from "../../account/party/party-kinds";
import { useSameNameConfirm } from "../../account/party/same-name";
import type { Pack, ProductGroup } from "../../product/products/product-tile";
import { productTitle } from "../../product/products/product-tile";
import type { LedgerChoice } from "../pickers/ledger-picker";
import { useBuyerPhoneMatches } from "../pickers/party-finder";
import { refOkFor } from "../shared/bank-mode";
import { moveCard, useCardHistory } from "../shared/card-steps";
import { momentOf } from "../shared/form-basics";
import type { QrItem } from "../shared/qr-spot";
import type { GridPlace } from "../shared/split-grid";
import { earlyKey, firstLocked, lockedPart } from "../shared/locked-godowns";
import { type OrderMove, orderMovesOf } from "../shared/order-moves";
import type { ExchangeHandoff } from "../sale-return/state";
import { changesOf, leftOn, orderedOn, pastOrder, type SaleChange } from "./changes";

// what every sale sends: the day, remarks, vehicle, items, charges, discount and cash or credit
type SaleBase = Pick<
  RouterInputs["transactions"]["sale"]["create"],
  | "dateTime"
  | "remarks"
  | "vehicleNumber"
  | "lines"
  | "discount"
  | "transportCharges"
  | "packingCharges"
  | "loadingCharges"
  | "kind"
> & { saveKey: string };

// the cards, in order: the cart, the amount (charges and a cash discount), cash or credit, who bought it, what was
// received and where it came into (cash only), then the day, vehicle, remarks and Save
export type SaleStep =
  "products" | "amount" | "money" | "customer" | "received" | "source" | "details";
const ALL_STEPS: SaleStep[] = [
  "products",
  "amount",
  "money",
  "customer",
  "received",
  "source",
  "details",
];

// the TDS a buyer takes from what it pays us, by law (section 194Q), as the server uses it
export const SALE_TDS_RATE = 0.1;
const PAN = /^[A-Z]{5}\d{4}[A-Z]$/;
const round2 = (n: number) => Math.round(n * 100) / 100;

// a cash sale's taxable value from which the buyer's name and phone are needed (GST rule 46), as the server checks it
export const NAMED_BUYER_FROM = 50_000;

// one pack size in the cart: a new price with GST ("" keeps its saved price), how many, and how many leave each godown
export type CartLine = {
  productId: string;
  newPrice: string;
  quantity: string;
  godowns: Record<string, string>;
  // asked on Add to cart: yes, sell it below what a pack costs
  belowCostOk?: boolean;
  // asked on Add to cart at ₹0: yes, give it free
  freeOk?: boolean;
  // an item replaced on a return (Buy something else): fixed at the rate it first sold at (paise before GST); it can't
  // be changed or taken out
  fixedRate?: number;
  // a product its order waits for by name, sent for an any-brand item too: that item's part of the quantity and of the
  // godowns (both are counted in the line's own)
  any?: { quantity: string; godowns: Record<string, string> };
};

// the id of a cart row whose product is in only for an any-brand item, none of it yet for its own (the others go by the
// product's id)
const ANY_PART = "|any";
const productOf = (rowId: string) => rowId.replace(ANY_PART, "");
// two parts of a product's line added up, or one taken from the other, godown by godown
const addTo = (a: string | undefined, b: string | undefined, sign: 1 | -1) =>
  String(Math.max(0, (Number(a) || 0) + sign * (Number(b) || 0)));
// so many packs taken from a line's godowns, one godown after the other
const takeFrom = (godowns: Record<string, string>, packs: number) => {
  let rest = packs;
  return Object.fromEntries(
    Object.entries(godowns).flatMap(([id, v]) => {
      const take = Math.min(rest, Number(v) || 0);
      rest -= take;
      return take > 0 ? [[id, String(take)]] : [];
    }),
  );
};
const addParts = (a: Record<string, string>, b: Record<string, string>, sign: 1 | -1) =>
  Object.fromEntries(
    [...new Set([...Object.keys(a), ...Object.keys(b)])]
      .map((id) => [id, addTo(a[id], b[id], sign)] as const)
      .filter(([, v]) => v !== "0"),
  );

// a godown holding a pack size: its name, how many it has, and whether it's being counted (locked)
export type GodownHold = {
  godownId: string;
  name: string;
  held: number;
  counting: boolean;
  countingBy?: string | null;
  office?: boolean;
};

// an order's item of any brand being shared out among its brands: the brands chosen so far, the brand whose
// card is open, and whether it was in the cart already. Nothing of it is in the cart until Add to cart
export type Choosing = {
  lineId: string;
  lines: CartLine[];
  brandFor: string | null;
  saved: boolean;
};

// a line's figures in paise, as the server works them out: the rate before GST from the price with GST, its value, the
// GST on it and its total
export function lineFigures(priceGst: number, quantity: number, gstPercent: number) {
  const rate = Math.round((priceGst * 100 * 100) / (100 + gstPercent));
  const value = rate * quantity;
  const tax = Math.round((value * gstPercent) / 100);
  return { rate, value, tax, total: value + tax };
}

// the price a line sells at: the new price typed, or the pack's saved price with GST
export const priceOf = (line: Pick<CartLine, "newPrice">, pack: Pick<Pack, "priceAfterGst">) =>
  parseAmount(line.newPrice) ?? pack.priceAfterGst ?? 0;

// the godowns' parts of a line, as numbers
export const placedOf = (line: Pick<CartLine, "godowns">) =>
  Object.values(line.godowns).reduce((a, v) => a + (Number(v) || 0), 0);

// everything the sale form holds and works out. Made once in SaleEntry; every card reads it with useSaleEntry()
export function useSaleEntryState({
  isAdmin,
  exchange = null,
  onDiscard,
}: {
  isAdmin: boolean;
  // an exchange's new sale: the return it goes with (saved together), its total counted as received
  exchange?: ExchangeHandoff | null;
  onDiscard: () => void;
}) {
  const t = useTranslations("transactions.sale");
  const tc = useTranslations("transactions.chat");
  // (the due stage's words are a purchase's)
  const tp = useTranslations("transactions.purchase");
  const locale = useLocale();
  const router = useRouter();
  // ?countLine= (from a stock count's mismatch, sale not recorded): saving resolves that count line
  const countLine = useSearchParams().get("countLine");
  const { countLine: counted } = useCountLine(countLine);
  // a sale for a count's shortage: only the counted pack size, from the counted godown, at most the shortage left
  const countCap = counted?.kind === "sale" ? counted : null;
  const sameName = useSameNameConfirm();
  const {
    products: liveProducts,
    categories,
    stock: liveStock,
    placeOfBusiness,
    banks,
    order: liveOrder,
    orderClosed,
    refreshItems,
    orderLedger,
    loading,
    settled,
    loadFailed,
    retryLoad,
    saveSale,
    exchangeLedger,
    saving: creating,
    saved,
  } = useSaleData();
  const { saveExchange, saving: exchanging, saved: exchangeSaved } = useSaveReturn();
  // the stock, prices and order the form reads: as they were when it opened, so nothing moves while items are added.
  // Cart, the cart's Next and Save compare them with now and ask about each item that changed, then they turn to now's
  // (a godown being counted is always as it is now). `off`: the cart's items made inactive, kept to be shown;
  // `dropped`: the cart's items the order had and doesn't any more
  type Seen = {
    products: NonNullable<typeof liveProducts>;
    stock: NonNullable<typeof liveStock>;
    order: typeof liveOrder;
    off: Set<string>;
    dropped: Set<string>;
  };
  const [seen, setSeen] = useState<Seen | null>(null);
  useEffect(() => {
    if (!seen && !loading && settled && liveProducts && liveStock)
      setSeen({
        products: liveProducts,
        stock: liveStock,
        order: liveOrder,
        off: new Set(),
        dropped: new Set(),
      });
  }, [seen, loading, settled, liveProducts, liveStock, liveOrder]);
  const products = seen?.products ?? liveProducts;
  const stock = seen?.stock ?? liveStock;
  const order = seen ? seen.order : liveOrder;
  // the answers
  // (Buy something else from a return: its replaced items are in already, fixed)
  const [lines, setLines] = useState<CartLine[]>(() =>
    (exchange?.replaced ?? []).map((r) => ({
      productId: r.productId,
      newPrice: String(Math.round(r.rate * (1 + r.gstRate / 100)) / 100),
      quantity: String(r.quantity),
      godowns: r.godowns,
      belowCostOk: true,
      fixedRate: r.rate,
    })),
  );
  const fixed = (productId: string) =>
    lines.some((l) => l.productId === productId && l.fixedRate != null);
  // the counted item stays in the cart (its price and quantity can still change)
  const kept = (productId: string) => fixed(productId) || countCap?.productId === productId;
  const [discount, setDiscount] = useState("");
  const [transport, setTransport] = useState("");
  const [packing, setPacking] = useState("");
  const [loadingCharges, setLoadingCharges] = useState("");
  const [kind, setKind] = useState<"cash" | "credit" | null>(null);
  // credit: days until it's due, 30 unless changed (emptied: no set period), as a purchase's
  const [creditDays, setCreditDays] = useState("30");
  // cash: what came into cash and each bank account (a card each), how each came in and its reference
  const [gridTexts, setGridTexts] = useState<Record<string, string>>({});
  const [gridModes, setGridModes] = useState<Record<string, BankMode | null>>({});
  const [refs, setRefs] = useState<Record<string, { mode: BankMode; text: string }>>({});
  // the customer, searched and picked (cash or credit), or someone new: on credit a new customer (their details typed
  // on the card), for cash the buyer below; a picked one's details changed here
  const [customer, setCustomer] = useState<LedgerChoice>(null);
  // the picked customer's details changed in Edit: kept here, saved only with the sale (dropped when someone else is
  // picked)
  const [customerEdit, setCustomerEdit] = useState<HeldPartyEdit | null>(null);
  const editedId = customer?.kind === "ledger" ? (customer.ledger.referenceId ?? null) : null;
  if (customerEdit && customerEdit.input.id !== editedId) setCustomerEdit(null);
  const [newParty, setNewParty] = useState<PartyDraft>(() => emptyParty());
  const [editingCustomer, setEditingCustomer] = useState(false);
  // cash: the buyer's name and phone, and their address (our place of business, until changed): one for billing and
  // shipping, and a second when it ships somewhere else
  const [buyerName, setBuyerName] = useState("");
  const [buyerPhone, setBuyerPhone] = useState("");
  // (and their email, optional; kept on the sale only, as the rest)
  const [buyerEmail, setBuyerEmail] = useState("");
  const [addresses, setAddresses] = useState<AddressDraft[]>(() => [emptyAddress(true)]);
  // cash, to a saved customer: what they handed over (typed only when they owe from before), whether they deducted
  // TDS, and their PAN when TDS is on and none is saved
  const [receivedText, setReceivedText] = useState("");
  const [tdsOnIt, setTdsOnIt] = useState(false);
  const [pan, setPan] = useState("");
  // cash, to a customer with an advance with us: whether it's set off against this bill (on unless switched off, as a
  // purchase's)
  // a first address in our place of business's town, district, state and PIN (empty until that's in hand)
  function placeAddress(): AddressDraft {
    const a = emptyAddress(true);
    return placeOfBusiness
      ? {
          ...a,
          city: placeOfBusiness.city,
          district: placeOfBusiness.district,
          state: placeOfBusiness.state,
          stateCode: placeOfBusiness.stateCode as StateCode,
          postalCode: placeOfBusiness.postalCode,
        }
      : a;
  }
  // the place of business fills the first address's town, district, state and PIN once it's in hand (only while
  // nothing's been typed in it); its line and landmark are left to type
  useEffect(() => {
    if (!placeOfBusiness) return;
    setAddresses((all) =>
      all.length === 1 && all[0]!.city === "" && all[0]!.postalCode === ""
        ? [
            {
              ...all[0]!,
              city: placeOfBusiness.city,
              district: placeOfBusiness.district,
              state: placeOfBusiness.state,
              stateCode: placeOfBusiness.stateCode as StateCode,
              postalCode: placeOfBusiness.postalCode,
            },
          ]
        : all,
    );
  }, [placeOfBusiness]);
  // the day it's dated (today until changed), the vehicle the goods leave in and its remarks
  const [day, setDay] = useState(() => indiaDay(new Date()));
  const [vehicle, setVehicle] = useState("");
  const [remarks, setRemarks] = useState("");
  // made when the form opens: a second save with it (a retry after the connection dropped) gets the first one's result
  const [saveKey] = useState(() => crypto.randomUUID());
  const [saveError, setSaveError] = useState<string | null>(null);
  // Save refused because the customer's balance changed meanwhile (another sale or receipt of theirs saved first): it
  // before and now (₹, owed +, advance −), told in an alert before going back to Payment
  const [balanceMoved, setBalanceMoved] = useState<{ was: number; now: number } | null>(null);
  // Next or Save was tapped with something missing: what's missing shows in red
  const [tried, setTried] = useState(false);
  // a cash sale under 50,000 taxable value (not on an order): no search, the buyer's address is asked straight away
  // (Change brings the search back)
  const [searchSaved, setSearchSaved] = useState(false);

  // an exchange opens with its buyer: the customer (fixed), or a walk-in's name and phone on a cash sale
  const exchangeFilled = useRef(false);
  useEffect(() => {
    if (!exchange || exchangeFilled.current || (exchange.customer && !exchangeLedger)) return;
    exchangeFilled.current = true;
    if (exchange.customer && exchangeLedger)
      setCustomer({ kind: "ledger", ledger: exchangeLedger });
    else {
      setKind("cash");
      setCustomer({ kind: "party" });
      setBuyerName(exchange.buyer?.name ?? "");
      setBuyerPhone(exchange.buyer?.phone ?? "");
    }
  }, [exchange, exchangeLedger]);
  const exchangeWalkIn = !!exchange && !exchange.customer;
  // what an exchange's return puts back in stock (the new sale can take it), each godown's part
  const backQty = (productId: string) =>
    exchange?.saleReturn.lines.find((l) => l.productId === productId)?.quantity ?? 0;
  const backPart = (productId: string, godownId: string) =>
    exchange?.saleReturn.lines
      .find((l) => l.productId === productId)
      ?.godowns.find((g) => g.godownId === godownId)?.quantity ?? 0;

  // the products stage's picks (a sale not on an order): kept here, so they stay while the cart is open
  const [browse, setBrowse] = useState<{
    categoryId: string | null;
    subCategoryId: string | null;
    brand: string | null;
  }>({
    categoryId: null,
    subCategoryId: null,
    brand: null,
  });
  // a dispatch on an order: its items' filters, and whether it's on Add other products
  const [orderBrowse, setOrderBrowse] = useState<{
    category: string | null;
    sub: string | null;
    brand: string | null;
  }>({
    category: null,
    sub: null,
    brand: null,
  });
  const [othersOpen, setOthersOpen] = useState(false);

  // each pack size with its product, to find a line's name, photo, price and GST %
  const packs = new Map<string, { group: ProductGroup; pack: Pack }>();
  for (const group of products ?? [])
    for (const pack of group.packs) packs.set(pack.productId, { group, pack });
  const packOf = (id: string) => packs.get(id) ?? null;
  const nameOf = (id: string) => {
    const p = packOf(id);
    return p
      ? `${productTitle(p.group)} ${packLabel(p.pack.packSize, p.pack.packSizeCode, p.pack.packCount)}`
      : "";
  };
  // the godowns holding each pack size, from what each godown holds
  const holds = new Map<string, GodownHold[]>();
  // (whether a godown is being counted: as it is now, so a count that starts stops the sale at once)
  const godownNow = new Map((liveStock ?? []).map((g) => [g.godownId, g]));
  for (const g of stock ?? [])
    for (const product of g.products)
      for (const p of product.packs)
        if (p.quantity > 0)
          holds.set(p.productId, [
            ...(holds.get(p.productId) ?? []),
            {
              godownId: g.godownId,
              name: g.godownName,
              held: p.quantity,
              counting: (godownNow.get(g.godownId) ?? g).beingCounted,
              countingBy: (godownNow.get(g.godownId) ?? g).countingBy,
              office: g.type === "office",
            },
          ]);
  // the godowns that hold a pack size now
  const godownsOf = (productId: string): GodownHold[] => {
    const now = holds.get(productId) ?? [];
    // an exchange: what its return puts back in each godown counts as there
    if (exchange) {
      const back = exchange.saleReturn.lines.find((l) => l.productId === productId)?.godowns ?? [];
      const named = godownNow;
      return [
        ...now.map((h) => ({ ...h, held: h.held + backPart(productId, h.godownId) })),
        ...back
          .filter((b) => !now.some((h) => h.godownId === b.godownId))
          .map((b) => ({
            godownId: b.godownId,
            name: named.get(b.godownId)?.godownName ?? "",
            held: b.quantity,
            counting: named.get(b.godownId)?.beingCounted ?? false,
            countingBy: named.get(b.godownId)?.countingBy ?? null,
            office: named.get(b.godownId)?.type === "office",
          })),
      ];
    }
    return now;
  };
  // a dispatch on a sale order: the order's line for a pack size, its own, or an open row (no brand) of its sub-category
  // and pack size, which any brand fills
  const orderLine = (productId: string) => {
    const named = order?.lines.find((l) => l.productId === productId);
    if (named) return named;
    const found = packOf(productId);
    if (!found) return null;
    const { group, pack } = found;
    return (
      order?.lines.find(
        (l) =>
          l.productId === null &&
          l.subCategoryId === group.subCategoryId &&
          l.packSize === pack.packSize &&
          l.packSizeCode === pack.packSizeCode &&
          l.packCount === pack.packCount,
      ) ?? null
    );
  };
  // how many of a pack size the order still waits for
  const orderLeft = (productId: string) => {
    const l = orderLine(productId);
    return l ? Math.max(0, l.quantity - l.delivered) : 0;
  };
  // how many of a named item the order still waits for
  const namedLeft = (productId: string) => {
    const l = order?.lines.find((x) => x.productId === productId);
    return l ? Math.max(0, l.quantity - l.delivered) : 0;
  };
  type OrderLine = NonNullable<typeof order>["lines"][number];
  // a product is of an any-brand item's sub-category and pack size
  const sameSize = (l: OrderLine, productId: string) => {
    const found = packOf(productId);
    return (
      !!found &&
      l.productId === null &&
      l.subCategoryId === found.group.subCategoryId &&
      l.packSize === found.pack.packSize &&
      l.packSizeCode === found.pack.packSizeCode &&
      l.packCount === found.pack.packCount
    );
  };
  // the any-brand item of a product's sub-category and pack size that the order still waits for
  const anyLineOf = (productId: string) =>
    order?.lines.find((l) => l.quantity > l.delivered && sameSize(l, productId)) ?? null;
  // the any-brand item a product would go on: none for one the order still waits for by name (it has its own card)
  const openLineOf = (productId: string) =>
    namedLeft(productId) > 0 ? null : anyLineOf(productId);
  // a cart line's two parts: what goes for an any-brand item, and what doesn't (null: none of it). One the order waits
  // for by name can have both
  const anyPart = (l: CartLine): CartLine | null =>
    namedLeft(l.productId) > 0
      ? l.any
        ? { ...l, ...l.any, any: undefined }
        : null
      : openLineOf(l.productId)
        ? l
        : null;
  const ownPart = (l: CartLine): CartLine | null => {
    if (openLineOf(l.productId)) return null;
    if (namedLeft(l.productId) === 0 || !l.any) return l;
    const quantity = addTo(l.quantity, l.any.quantity, -1);
    return quantity === "0"
      ? null
      : { ...l, quantity, godowns: addParts(l.godowns, l.any.godowns, -1), any: undefined };
  };
  // the parts back as one line, at the price of `last`, the one just changed
  const joined = (own: CartLine | null, any: CartLine | null, last: CartLine): CartLine | null => {
    const part = any ? { quantity: any.quantity, godowns: any.godowns } : undefined;
    const price = { newPrice: last.newPrice, belowCostOk: last.belowCostOk };
    if (own && any)
      return {
        ...own,
        ...price,
        quantity: addTo(own.quantity, any.quantity, 1),
        godowns: addParts(own.godowns, any.godowns, 1),
        any: part,
      };
    return own ? { ...own, any: undefined } : any ? { ...any, any: part } : null;
  };
  // whether the order has a product at all, by name or as a brand of an any-brand item (all sent or not): it goes only up
  // to what the order still waits for, and isn't among the other products
  const onOrder = (productId: string, of = order) =>
    !!of?.lines.some((l) => l.productId === productId || sameSize(l, productId));
  // how many an order's item still waits for. One of any brand: less what the cart sends of a named item past its own
  // number (that counts here, as the server counts it)
  const pastNamed = (l: OrderLine, c: CartLine) =>
    namedLeft(c.productId) > 0 && sameSize(l, c.productId)
      ? Math.max(0, (Number(ownPart(c)?.quantity) || 0) - namedLeft(c.productId))
      : 0;
  const itemLeft = (l: OrderLine) =>
    l.productId
      ? namedLeft(l.productId)
      : Math.max(0, l.quantity - l.delivered - lines.reduce((a, c) => a + pastNamed(l, c), 0));
  // what of a pack size a sale on `of` can take beside what's in `cart`: its free stock, with what the order holds back
  // for it and what an exchange brings back; and never past what's free of its sub-category and pack size, every brand
  // together (what orders naming no brand hold is left out of that, but this order's own), less what the cart's other
  // brands take of it
  const freeBeside = (
    p: Pack,
    of: typeof order,
    cart: Pick<CartLine, "productId" | "quantity">[],
  ) => {
    const heldFor = (id: string) => of?.lines.find((x) => x.productId === id)?.held ?? 0;
    const own = packOf(p.productId);
    const alike = (id: string) => {
      const x = packOf(id);
      return (
        !!x &&
        !!own &&
        x.group.subCategoryId === own.group.subCategoryId &&
        x.pack.packSize === own.pack.packSize &&
        x.pack.packSizeCode === own.pack.packSizeCode &&
        x.pack.packCount === own.pack.packCount
      );
    };
    const back = (exchange?.saleReturn.lines ?? [])
      .filter((l) => alike(l.productId))
      .reduce((a, l) => a + l.quantity, 0);
    const others = cart
      .filter((l) => l.productId !== p.productId && alike(l.productId))
      .reduce((a, l) => a + Math.max(0, (Number(l.quantity) || 0) - heldFor(l.productId)), 0);
    const mine = heldFor(p.productId);
    const size =
      p.sizeFree +
      mine +
      (of?.lines.find((l) => sameSize(l, p.productId))?.held ?? 0) +
      back -
      others;
    return Math.max(0, Math.min(p.unreservedQuantity + mine + backQty(p.productId), size));
  };
  // the cart as it would be: while an any-brand item's popup is open, with the brands chosen there for it
  const cartNow = () =>
    choosing
      ? [
          ...lines.flatMap((l) =>
            anyLineOf(l.productId)?.id === choosing.lineId ? (ownPart(l) ?? []) : [l],
          ),
          ...choosing.lines,
        ]
      : lines;
  // what of a pack size this sale can take (made inactive: none)
  const freeOf = (p: Pack) => (seen?.off.has(p.productId) ? 0 : freeBeside(p, order, cartNow()));
  // what of it an any-brand item can take: not what the order still waits for by name, nor what the cart sends of that
  const freeForAny = (p: Pack) => {
    const named = namedLeft(p.productId);
    if (named === 0) return freeOf(p);
    const line = lines.find((l) => l.productId === p.productId);
    const own = line ? Number(ownPart(line)?.quantity) || 0 : 0;
    return Math.max(0, freeOf(p) - Math.max(named, own));
  };
  // the price a pack was ordered at (with GST, before the order's discount, which goes in the Discount box instead),
  // as a new price to start from; "" when it's the saved price, or the pack isn't waited for
  const orderPrice = (p: Pack) => {
    const l = orderLine(p.productId);
    // (none agreed on the order: the saved price)
    if (!l || l.total === null || l.quantity === 0 || orderLeft(p.productId) === 0) return "";
    const each = round2((l.total + l.orderDiscountShare) / l.quantity);
    return each === p.priceAfterGst ? "" : String(each);
  };
  // a pack size can be sold once it has a GST % and stock it can take (with no saved price, one is typed on its card)
  const sellable = (p: Pack) => p.gstPercent != null && freeOf(p) > 0;

  // the cart, worked out
  const figures = lines.map((l) => {
    const p = packOf(l.productId)?.pack;
    // a replaced item: at its fixed rate
    if (l.fixedRate != null) {
      const value = l.fixedRate * (Number(l.quantity) || 0);
      const tax = Math.round((value * (p?.gstPercent ?? 0)) / 100);
      return { rate: l.fixedRate, value, tax, total: value + tax };
    }
    return lineFigures(p ? priceOf(l, p) : 0, Number(l.quantity) || 0, p?.gstPercent ?? 0);
  });
  // the cart's rows, a line each
  const cartRows = lines.map((l, i) => ({
    id: ownPart(l) ? l.productId : l.productId + ANY_PART,
    quantity: l.quantity,
    rate: figures[i]!.rate,
    total: figures[i]!.total,
  }));
  const itemsPaise = figures.reduce((a, f) => a + f.total, 0);
  const valuePaise = figures.reduce((a, f) => a + f.value, 0);
  const itemsTotal = itemsPaise / 100;
  const paise = (v: string) => Math.round((parseAmount(v) ?? 0) * 100);
  const chargesPaise = paise(transport) + paise(packing) + paise(loadingCharges);
  // the bill before the cash discount, the discount (never more than the bill), then what's to be received rounded to
  // the rupee (the difference is Round off), as the server does
  const grossPaise = itemsPaise + chargesPaise;
  const offPaise = Math.min(paise(discount), grossPaise);
  const figuredPaise = grossPaise - offPaise;
  const totalPaise = Math.round(figuredPaise / 100) * 100;
  const roundOff = (totalPaise - figuredPaise) / 100;
  const total = totalPaise / 100;

  // a dispatch on a sale order: the order's discount for what goes now (each item's share, by the part of it that
  // goes) fills the Discount box, again whenever the cart changes, until a discount is typed: then it's left as typed
  const [discountTyped, setDiscountTyped] = useState(false);
  const typeDiscount = (v: string) => {
    setDiscountTyped(true);
    setDiscount(v);
  };
  const orderOffPaise = order
    ? lines.reduce((a, l) => {
        const o = orderLine(l.productId);
        return o && o.quantity > 0
          ? a + Math.round((o.orderDiscountShare * 100 * (Number(l.quantity) || 0)) / o.quantity)
          : a;
      }, 0)
    : 0;
  useEffect(() => {
    if (order && !discountTyped) setDiscount(orderOffPaise > 0 ? String(orderOffPaise / 100) : "");
  }, [order, orderOffPaise, discountTyped]);
  // the taxable value: the items' value before GST, and the charges with their GST taken out at the highest GST rate
  // among the items (packing, transport and loading are part of the supply), as the server does
  const chargeRate = Math.max(0, ...lines.map((l) => packOf(l.productId)?.pack.gstPercent ?? 0));
  const chargeTaxable = Math.round((chargesPaise * 100) / (100 + chargeRate));
  const taxable = (valuePaise + chargeTaxable) / 100;
  // a cash sale from ₹50,000 taxable value names its buyer
  const buyerNeeded = kind === "cash" && taxable >= NAMED_BUYER_FROM;

  // an item's saved price when last asked about, where that isn't the one the form reads: one still to be asked stays
  // here till it is. Added or changed on its card, it's the price shown there
  const [priceKnown, setPriceKnown] = useState<Record<string, number | null>>({});
  const forgetPrice = (ids: string[]) =>
    setPriceKnown((all) =>
      Object.fromEntries(Object.entries(all).filter(([id]) => !ids.includes(id))),
    );
  // (one the order dropped, taken out or put in again: not that any more)
  const forgetDropped = (id: string) =>
    setSeen((was) => was && { ...was, dropped: new Set([...was.dropped].filter((x) => x !== id)) });
  // change the cart: put one in (or change it, from the product card), or take it out
  // (one with an any-brand part: changed, its own item gets what it waits for first and the any-brand one the rest, as
  // the server counts them)
  const putLine = (line: CartLine) => {
    forgetPrice([line.productId]);
    forgetDropped(line.productId);
    placeLine(line);
  };
  const placeLine = (line: CartLine) =>
    setLines((all) => {
      const was = all.find((l) => l.productId === line.productId);
      if (!was) return [...all, line];
      const waits = namedLeft(line.productId);
      const rest =
        line.quantity === was.quantity
          ? Number(was.any?.quantity) || 0
          : Math.max(0, (Number(line.quantity) || 0) - waits);
      const any =
        was.any && rest > 0
          ? { quantity: String(rest), godowns: takeFrom(line.godowns, rest) }
          : undefined;
      const next = { ...line, any };
      return all.map((l) => (l === was ? next : l));
    });
  // (a replaced item stays)
  const removeLine = (rowId: string) => {
    forgetPrice([productOf(rowId)]);
    forgetDropped(productOf(rowId));
    setLines((all) => all.filter((l) => l.productId !== productOf(rowId) || kept(l.productId)));
  };
  // the product card over the page: the pack size being added or changed (never a replaced item)
  const [cardFor, setCardOpen] = useState<string | null>(null);
  // an any-brand item's popup: opened from its card, or from one of its brands in the cart with all of them chosen
  const [choosing, setChoosing] = useState<Choosing | null>(null);
  const openChoices = (lineId: string, brandFor: string | null = null) => {
    const chosen = lines.flatMap((l) =>
      anyLineOf(l.productId)?.id === lineId ? (anyPart(l) ?? []) : [],
    );
    setChoosing({ lineId, lines: chosen, brandFor, saved: chosen.length > 0 });
  };
  // its brands go in the cart (in place of those there before; none: all of them come out)
  const putChoices = (lineId: string, chosen: CartLine[]) => {
    forgetPrice(chosen.map((c) => c.productId));
    setLines((all) => {
      const rest = all.flatMap((l) =>
        anyLineOf(l.productId)?.id === lineId ? (ownPart(l) ?? []) : [l],
      );
      for (const c of chosen) {
        const at = rest.findIndex((l) => l.productId === c.productId);
        const line = namedLeft(c.productId) > 0 ? joined(rest[at] ?? null, c, c)! : c;
        if (at >= 0) rest[at] = line;
        else rest.push(line);
      }
      return rest;
    });
  };
  const setCardFor = (rowId: string | null) => {
    const productId = rowId && productOf(rowId);
    const open = productId ? openLineOf(productId) : null;
    if (open) return openChoices(open.id);
    if (productId === null || !fixed(productId)) setCardOpen(rowId);
  };
  // packs said to have left a godown before its count began (pack size | godown), and the card that opens asking it
  const [early, setEarly] = useState<Set<string>>(() => new Set());
  const markEarly = (productId: string, godownId: string) =>
    setEarly((was) => new Set(was).add(earlyKey(productId, godownId)));
  const isEarly = (productId: string, godownId: string) => early.has(earlyKey(productId, godownId));
  const [askFor, setAskFor] = useState<string | null>(null);
  // the item whose card opens with its quantity and godowns empty, to be given again (the cart keeps them till it's saved)
  const [emptyFor, setEmptyFor] = useState<string | null>(null);

  // cash: what's received. A walk-in pays the bill. A saved customer pays any part of what's due (this bill and what
  // they owe from before): the old due first, then this bill, the rest staying owed; anything past it all is an
  // advance with us, as on a receipt; they may have deducted TDS from it. Staff see no balances but this
  // customer's, asked for once they're picked
  const pickedLedger = customer?.kind === "ledger" ? customer.ledger : null;
  const { balance: balanceForStaff } = useCustomerBalance(
    !isAdmin && pickedLedger?.party ? pickedLedger.id : null,
  );
  const picked = pickedLedger && {
    ...pickedLedger,
    balance: pickedLedger.balance ?? balanceForStaff ?? null,
  };
  const pickedId = picked?.id ?? null;
  const tdsCan = kind === "cash" && !!picked?.party;
  const tdsIs = tdsCan && tdsOnIt;
  // an exchange's return goes on the customer's account first (off what they owe, or as advance)
  const returnCredit = exchange?.customer ? exchange.total : 0;
  const accountNow = picked?.balance
    ? round2(
        (picked.balance.today.side === "debit" ? 1 : -1) * picked.balance.today.amount -
          returnCredit,
      )
    : 0;
  const owedBefore = Math.max(0, accountNow);
  // what a saved customer owes from before, for cash and credit alike
  const oldDue = !picked?.party ? 0 : owedBefore;
  // an advance they already have with us (their account is in credit), and what of it is set off against this bill
  // (as much as the bill takes), once they say so
  // (set off on cash only; on credit it's shown, and stays theirs)
  const accountAdvance = picked?.party && accountNow < 0 ? -accountNow : 0;
  const heldAdvance = tdsCan ? accountAdvance : 0;
  // the first line of both payment stages: what their account had before this sale, an advance or else the old due, ₹0
  // too (someone new). Not known (still being read, or it couldn't be): "–", never a wrong ₹0
  const accountBefore = {
    kind: accountAdvance > 0 ? ("advance" as const) : ("due" as const),
    amount: accountAdvance > 0 ? accountAdvance : oldDue,
    unknown: !!picked?.party && !picked.balance,
  };
  const setOff = Math.min(heldAdvance, total);
  const billLeft = round2(total - setOff);
  const dueNow = round2(oldDue + billLeft);
  // a saved customer's is typed: any part of what's due (the rest stays owed) or more; a walk-in pays the bill
  // an exchange's walk-in: the return pays for the bill first; what it doesn't cover is received, what's over it is paid
  // back in cash with the return
  const exchangeIn = exchangeWalkIn ? Math.min(exchange!.total, total) : 0;
  const exchangePayBack = exchangeWalkIn ? Math.max(0, round2(exchange!.total - total)) : 0;
  // a saved customer's is typed as what they want to settle; the TDS they deducted comes off it, and the rest is received
  const wanted = tdsCan ? (parseAmount(receivedText) ?? 0) : round2(total - exchangeIn);
  const received = tdsIs ? round2(wanted * (1 - SALE_TDS_RATE / 100)) : wanted;
  const tdsAmount = round2(wanted - received);
  const advance = tdsCan && picked?.balance && wanted > dueNow ? round2(wanted - dueNow) : 0;
  const panNeeded = tdsIs && !picked?.party?.hasPan;
  const panOk = !panNeeded || PAN.test(pan);
  // something came in, or the advance set off pays for it (all of it, or the rest stays owed)
  const receivedOk = (received > 0 || setOff > 0) && panOk;
  const typeReceived = setReceivedText;
  const flipTds = setTdsOnIt;
  // an advance in it: asked once before going on ("Did you receive ₹X as advance?"); asked again if the advance changes
  const [advanceOk, setAdvanceOk] = useState<number | null>(null);
  const [askingAdvance, setAskingAdvance] = useState<((go: boolean) => void) | null>(null);
  // a ₹0 bill from the discount (free items were asked about at Add): asked at Cart's Next whether to sell it free
  const [askingFree, setAskingFree] = useState<((go: boolean) => void) | null>(null);
  function confirmFree() {
    if (total !== 0 || offPaise === 0) return Promise.resolve(true);
    return new Promise<boolean>((answer) =>
      setAskingFree(() => (go: boolean) => {
        setAskingFree(null);
        answer(go);
      }),
    );
  }
  function confirmAdvance() {
    if (kind !== "cash" || advance <= 0 || advanceOk === advance) return Promise.resolve(true);
    return new Promise<boolean>((answer) =>
      setAskingAdvance(() => (go: boolean) => {
        setAskingAdvance(null);
        if (go) setAdvanceOk(advance);
        answer(go);
      }),
    );
  }
  // the bill amount changed (an item, a charge or the discount): the Received card starts again, as the purchase's
  // Paid card (what's received, each place's part, how each bank received it and its reference, TDS, the set off and
  // the advance asked about); a PAN typed stays, the customer being the same
  const totalSeen = useRef(total);
  useEffect(() => {
    if (totalSeen.current === total) return;
    totalSeen.current = total;
    setReceivedText("");
    setGridTexts({});
    setGridModes({});
    setRefs({});
    setTdsOnIt(false);
    setAdvanceOk(null);
  }, [total]);
  // someone else picked (or cash or credit changed): what was received starts again
  useEffect(() => {
    setReceivedText("");
    setTdsOnIt(false);
    setPan("");
  }, [pickedId, kind]);

  // cash: a card each for cash and every bank account, what came into it typed
  const gridPlaces: GridPlace[] = ["cash", ...(banks ?? []).map((b) => b.id)].map((id) => {
    const b = banks?.find((x) => x.id === id);
    return {
      id,
      name: id === "cash" ? tc("cash") : b ? bankNameIn(b.bankName, locale) : "",
      sub: id === "cash" ? null : `••${b?.last4 ?? ""}`,
      held: null,
      text: gridTexts[id] ?? "",
      amount: Number(gridTexts[id]) || 0,
      mode: id === "cash" ? null : (gridModes[id] ?? null),
    };
  });
  const gridTotal = Math.round(gridPlaces.reduce((sum, p) => sum + p.amount, 0) * 100) / 100;
  const gridAccs = gridPlaces.filter((p) => p.id !== "cash" && p.amount > 0);
  const refOf = (id: string, mode: BankMode | null) =>
    mode && refs[id]?.mode === mode ? refs[id]!.text : "";
  const upiIdsOf = (id: string) => banks?.find((b) => b.id === id)?.upiIds ?? [];
  // the cards add up to what's received; every account says how it came in, with a reference that fits, and an
  // account by UPI has a UPI ID of ours
  const intoOk =
    received > 0 &&
    gridTotal === received &&
    gridAccs.every(
      (p) =>
        p.mode !== null &&
        refOkFor(p.mode, refOf(p.id, p.mode)) &&
        (p.mode !== "upi" || upiIdsOf(p.id).length > 0),
    );
  // what's received changed: what came in where starts again
  useEffect(() => {
    setGridTexts({});
    setGridModes({});
  }, [received]);
  // a QR for each account by UPI with a UPI ID of ours, inside its card
  const qrItems: QrItem[] = gridAccs
    .filter((p) => p.mode === "upi" && upiIdsOf(p.id).length > 0)
    .map((p) => ({
      key: p.id,
      title: `${p.name} ${p.sub ?? ""}`.trim(),
      upiIds: upiIdsOf(p.id),
      payee: banks?.find((b) => b.id === p.id)?.accountHolderName ?? "",
      amount: p.amount,
    }));

  // someone new whose phone one of ours already has (whatever they are to us: a supplier, an employee…) shows them
  // instead, with Use: a new customer's on credit, a cash buyer's (not an order's buyer: the order's phone)
  const matches = useBuyerPhoneMatches(kind === "cash" ? buyerPhone : newParty.phone);
  const matched =
    customer?.kind === "party" &&
    (kind === "credit" || (kind === "cash" && !order)) &&
    matches.length > 0
      ? matches[0]!
      : null;
  // cash: the buyer's name and phone (a 10-digit mobile) are always asked, optional below ₹50,000 taxable value and
  // needed from it (a phone typed must be whole either way); every address typed in full
  // (a mobile, or a landline with its STD code, as the customer form takes it)
  const phoneOk = buyerPhone === "" || /^([6-9]\d{9}|0\d{10,11})$/.test(buyerPhone);
  // a second address is where it ships: the same place as the first is not another address
  const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const sameAddress =
    addresses.length > 1 &&
    (["addressLine1", "landmark", "city", "district", "postalCode"] as const).every((f) =>
      sameText(addresses[0]![f], addresses[1]![f]),
    ) &&
    addresses[0]!.stateCode === addresses[1]!.stateCode;
  const addressesOk =
    // (the first always; another added but left empty doesn't count)
    !sameAddress &&
    addresses.every(
      (a, i) => (i > 0 && blankAddress(a)) || !Object.values(addressProblems(a)).some(Boolean),
    );
  const emailOk = buyerEmail.trim() === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyerEmail.trim());
  const buyerOk =
    phoneOk && emailOk && (!buyerNeeded || (buyerName.trim() !== "" && buyerPhone !== ""));

  // an item in the cart with packs placed in a godown being counted now: Next stops and names it (opening it resets it)
  const locked = firstLocked(
    lines.map((l) => ({
      id: l.productId,
      name: nameOf(l.productId),
      spot: lockedPart(l.godowns, godownsOf(l.productId), (g) => isEarly(l.productId, g)),
    })),
  );
  // when each card is filled in
  const linesOk =
    !locked &&
    lines.length > 0 &&
    !lines.some((l) => seen?.dropped.has(l.productId)) &&
    lines.every((l) => {
      const p = packOf(l.productId)?.pack;
      const q = Number(l.quantity) || 0;
      return !!p && q >= 1 && q <= freeOf(p) && placedOf(l) === q;
    });
  const complete: Record<SaleStep, boolean> = {
    products: linesOk,
    // (a count's sale skips the products card: its items are checked here)
    // (₹0 too: asked about at Next)
    amount: total >= 0 && linesOk,
    money: kind !== null,
    // cash: how much is received (nothing, when the advance set off covers it);
    // credit: its due stage, the credit period never more than 365 days
    received:
      kind === "credit"
        ? creditDays === "" || Number(creditDays) <= 365
        : ((exchangeWalkIn || total === 0) && received === 0) || receivedOk,
    // where it came in, the whole of it
    source: kind === "credit" || received === 0 || intoOk,
    customer:
      customer?.kind === "ledger" ||
      (customer?.kind === "party" &&
        (kind === "credit"
          ? !matched && partyOk(newParty, true)
          : !matched && buyerOk && addressesOk)),
    details: day !== "",
  };
  // a credit sale takes no money now: its stage after the customer is its Due (the bill, the old due, the due and the
  // credit period), always; an exchange's walk-in is a cash sale: no Cash or credit
  // a count's sale starts on the cart: no products card; Source only when money comes in (cash)
  const STEPS = ALL_STEPS.filter(
    (s) =>
      !(s === "money" && exchangeWalkIn) &&
      !(s === "products" && countLine) &&
      !(s === "source" && (kind !== "cash" || received === 0)),
  );
  const [at, setAt] = useState<SaleStep>(countLine ? "amount" : "products");
  // a count's sale: the counted item put in once it's known, the whole shortage left, all from the counted godown, and
  // the sale dated the count's day
  const countFilled = useRef(false);
  useEffect(() => {
    if (!countCap || countFilled.current) return;
    countFilled.current = true;
    const q = String(countCap.quantity);
    setLines([
      {
        productId: countCap.productId,
        newPrice: "",
        quantity: q,
        godowns: { [countCap.godownId]: q },
      },
    ]);
    // dated the count's day until changed
    setDay(countCap.date);
  }, [countCap]);
  const current = STEPS.includes(at) ? at : at === "source" ? "received" : "customer";
  const index = STEPS.indexOf(current);
  const firstOpen = STEPS.findIndex((s) => !complete[s]);
  const ready = firstOpen === -1;
  const reachable = (s: SaleStep) => STEPS.indexOf(s) <= (ready ? STEPS.length - 1 : firstOpen);
  // phones: the summary folded into a bar above the card
  const [summaryOpen, setSummaryOpen] = useState(false);

  // the phone's Back goes to the card before
  const remember = useCardHistory<SaleStep | "others">(
    countLine ? "amount" : "products",
    (card) => {
      moveCard(() => {
        setTried(false);
        setEditingOrder(false);
        // (Add other products is the products stage's second card)
        if (card === "others" || card === "products") setOthersOpen(card === "others");
        setAt(card === "others" ? "products" : card);
      }, true);
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
  );
  function show(step: SaleStep) {
    moveCard(
      () => {
        setTried(false);
        setAt(step);
      },
      STEPS.indexOf(step) < index,
    );
    // (the products: back on the order's items or the other products, whichever it left)
    remember(step === "products" && othersOpen ? "others" : step);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  // a dispatch's products: on to Add other products (`others`), or back to the order's items, moving as any stage does
  function showItems(others: boolean) {
    moveCard(() => {
      setTried(false);
      setOthersOpen(others);
      setAt("products");
    }, !others);
    remember(others ? "others" : "products");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  // something missing: show it in red and put the cursor on its first field
  function guide() {
    setTried(true);
    setTimeout(
      () => document.querySelector<HTMLElement>('main section [aria-invalid="true"]')?.focus(),
      50,
    );
  }
  // an item in the cart with packs in a godown being counted now: its card opens (on the cart's stage), which resets
  // it and says why. True when it did
  function openLocked() {
    if (!locked) return false;
    openItem(locked.id);
    setAskFor(locked.id);
    return true;
  }
  // an item of the cart's card, opened over the products or the cart (from a later stage: back on the cart)
  function openItem(productId: string) {
    if (!(current === "products" || current === "amount")) {
      setTried(false);
      setAt("amount");
    }
    const open = openLineOf(productId);
    if (open) openChoices(open.id, productId);
    else setCardFor(cartRows.find((r) => productOf(r.id) === productId)?.id ?? productId);
  }

  // what changed for the cart's items since the form last read them
  const packsNow = new Map(
    (liveProducts ?? []).flatMap((g) => g.packs.map((p) => [p.productId, p] as const)),
  );
  const seenPrice = (id: string) =>
    id in priceKnown ? priceKnown[id]! : (packOf(id)?.pack.priceAfterGst ?? null);
  // what a godown holds of one now, with what an exchange brings back there
  const heldNow = (id: string, godownId: string) =>
    (godownNow
      .get(godownId)
      ?.products.flatMap((g) => g.packs)
      .find((p) => p.productId === id)?.quantity ?? 0) + backPart(id, godownId);
  // more than the order waits for, said No to reducing: how many the cart sent and the order waited for then. Not asked
  // again till either changes
  const [pastOk, setPastOk] = useState<Record<string, string>>({});
  const pastKey = (c: { lineId?: string | null; productId: string }) => c.lineId ?? c.productId;
  const pastSeen = (c: { yours: number; now: number }) => `${c.yours}|${c.now}`;
  // how many of a product someone else dispatched on the order since it was last read (`anyBrand`: of every brand of its
  // any-brand item)
  const sentSince = (productId: string, anyBrand: boolean) => {
    const any = anyBrand ? order?.lines.find((l) => sameSize(l, productId)) : null;
    return (liveOrder?.deliveries ?? [])
      .filter((d) => !order?.deliveries.some((x) => x.transactionId === d.transactionId))
      .flatMap((d) => d.items)
      .filter((i) => i.productId === productId || (!!any && sameSize(any, i.productId)))
      .reduce((a, i) => a + i.quantity, 0);
  };
  const changesNow = (): SaleChange[] => {
    // a dispatch: what the order doesn't have any more, then what's past what it still waits for (an item made inactive
    // is asked about as that)
    const ofOrder: SaleChange[] =
      order && liveOrder
        ? [
            ...lines
              .filter(
                (l) =>
                  (seen?.dropped.has(l.productId) || onOrder(l.productId)) &&
                  !onOrder(l.productId, liveOrder),
              )
              .map((l) => {
                const had = order.lines.filter(
                  (x) => x.productId === l.productId || sameSize(x, l.productId),
                );
                return {
                  productId: l.productId,
                  kind: "dropped" as const,
                  was: had.reduce((a, x) => a + Math.max(0, x.quantity - x.delivered), 0),
                  now: 0,
                  yours: Number(l.quantity) || 0,
                };
              }),
            ...pastOrder(lines, liveOrder.lines, sameSize)
              .filter((x) => pastOk[pastKey(x)] !== pastSeen(x))
              .map((x) => ({
                ...x,
                kind: "order" as const,
                was: leftOn(x, order.lines, sameSize),
                ordered: orderedOn(x, liveOrder.lines, sameSize),
                sent: sentSince(x.productId, true),
              })),
          ].filter((c) => packsNow.has(c.productId))
        : [];
    const asked = new Set(ofOrder.flatMap((c) => c.members ?? [c.productId]));
    return [...ofOrder, ...itemChanges((id) => !asked.has(id))];
  };
  // the stock, godowns and price of the cart's items (`of`: these only)
  const itemChanges = (of: (productId: string) => boolean): SaleChange[] => {
    // what's free now for each, one after another: an item takes its own before the next of its size (a replaced item,
    // which can't change, first), so only the one that doesn't fit any more is asked about
    const freeNow = new Map<string, number>();
    const before: Pick<CartLine, "productId" | "quantity">[] = [];
    for (const l of [...lines].sort(
      (a, b) => Number(b.fixedRate != null) - Number(a.fixedRate != null),
    )) {
      const p = packsNow.get(l.productId);
      if (!p) continue;
      const free = freeBeside(p, liveOrder, before);
      freeNow.set(l.productId, free);
      before.push({
        productId: l.productId,
        quantity: String(Math.min(Number(l.quantity) || 0, free)),
      });
    }
    return changesOf({
      // (a counted item made inactive can't come out: said under the button instead)
      lines: lines.filter(
        (l) => of(l.productId) && (packsNow.has(l.productId) || !kept(l.productId)),
      ),
      now: packsNow,
      free: (p) => freeNow.get(p.productId) ?? 0,
      held: heldNow,
      godownOf: (id) => {
        const g = godownNow.get(id) ?? stock?.find((x) => x.godownId === id);
        return { godown: g?.godownName ?? "", office: g?.type === "office" };
      },
      wasFree: (id) => {
        const p = packOf(id)?.pack;
        return p ? freeOf(p) : 0;
      },
      wasPrice: seenPrice,
    }).map((c) => ({ ...c, sent: sentSince(c.productId, false) }));
  };
  // what the customer wants more of on a dispatch's order, told as it's read again: an item added, or one ordered in a
  // larger quantity (in the cart or not). What leaves the order isn't told: only what's in the cart is asked about
  const orderMoves = () =>
    order && liveOrder
      ? orderMovesOf(order, liveOrder, (l) => Math.max(0, l.quantity - l.delivered))
      : [];
  // those not told yet, and the popup that tells them at Cart or the cart's Next
  const [moves, setMoves] = useState<OrderMove<OrderLine>[]>([]);
  const [tellMoves, setTellMoves] = useState(false);
  // the items to add, their cards still to open (null: none being added)
  const [adding, setAdding] = useState<string[] | null>(null);
  // none to add: on to where Cart or Next was going
  function closeMoves(add: string[]) {
    setMoves([]);
    setTellMoves(false);
    if (add.length > 0) setAdding(add);
    else setAfter((a) => ({ ...a, n: a.n + 1 }));
  }
  // each one's card in turn, as the one before closes (added or not), for its brand, quantity and godowns; then the cart,
  // to see the new total
  useEffect(() => {
    if (!adding || cardFor !== null || choosing) return;
    const [id, ...rest] = adding;
    if (id === undefined) {
      setAdding(null);
      setAfter((a) => ({ ...a, n: a.n + 1, stay: true }));
      return;
    }
    setAdding(rest);
    const item = order?.lines.find((l) => l.id === id);
    if (item?.productId === null) openChoices(id);
    else if (item && packOf(item.productId)) setCardFor(item.productId);
    // (as a card closes, or the next comes up)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adding, cardFor, choosing]);
  // the form turns to the stock, prices and order as they are now. The cart keeps its prices, and its items made
  // inactive meanwhile still show (none of them free)
  function readNow() {
    if (!liveProducts || !liveStock) return;
    const moved = orderMoves();
    setMoves((all) => [
      ...all.filter((m) => !moved.some((x) => x.item.id === m.item.id)),
      ...moved,
    ]);
    const off = lines.map((l) => l.productId).filter((id) => !packsNow.has(id));
    const merged = [...liveProducts];
    for (const id of off) {
      const gone = packOf(id);
      if (!gone) continue;
      const at = merged.findIndex((g) => g.key === gone.group.key);
      if (at >= 0) merged[at] = { ...merged[at]!, packs: [...merged[at]!.packs, gone.pack] };
      else merged.push({ ...gone.group, packs: [gone.pack] });
    }
    const priceNow = (id: string) => packsNow.get(id)?.priceAfterGst ?? null;
    // a changed price that isn't the item's own: still to be asked
    const unasked = (l: CartLine) => {
      const was = seenPrice(l.productId);
      return (
        was !== priceNow(l.productId) && (parseAmount(l.newPrice) ?? was) !== priceNow(l.productId)
      );
    };
    setPriceKnown(
      Object.fromEntries(lines.filter(unasked).map((l) => [l.productId, seenPrice(l.productId)])),
    );
    // (one at its saved price: that price is now typed on it)
    setLines((all) =>
      all.map((l) => {
        const was = seenPrice(l.productId);
        return l.fixedRate == null &&
          parseAmount(l.newPrice) === null &&
          was !== null &&
          was !== priceNow(l.productId)
          ? { ...l, newPrice: String(was) }
          : l;
      }),
    );
    // (an order completed or cancelled meanwhile stays as it was: nothing more goes on it, as `closedNow` says)
    const orderNow = liveOrder ?? order;
    const dropped = lines
      .map((l) => l.productId)
      .filter((id) => (seen?.dropped.has(id) || onOrder(id)) && !onOrder(id, orderNow));
    setSeen({
      products: merged,
      stock: liveStock,
      order: orderNow,
      off: new Set(off),
      dropped: new Set(dropped),
    });
  }

  // each change asked, one after another; then (`after`) on to the stage, or the save. `stay`: the cart has to be looked
  // at first (an item came out)
  type Go = SaleStep | "save";
  const [asking, setAsking] = useState<{
    change: SaleChange;
    product: { group: ProductGroup; pack: Pack } | null;
    rest: SaleChange[];
    go: Go;
    stay: boolean;
  } | null>(null);
  const [after, setAfter] = useState<{ n: number; go: Go; stay: boolean }>({
    n: 0,
    go: "amount",
    stay: false,
  });
  function askChanges(list: SaleChange[], go: Go, stay: boolean) {
    const [change, ...rest] = list;
    if (change) setAsking({ change, product: packOf(change.productId), rest, go, stay });
    else {
      setAsking(null);
      setAfter((a) => ({ n: a.n + 1, go, stay }));
    }
  }
  // A price: Update puts the saved one on the item (below cost, its card opens, which asks about that); Continue keeps
  // the item's own, not asked again until the saved one changes again (an item off the order, or past it: it's sold all the same).
  // Excess: what's past the stock comes out. Remove: it comes out. Change: its card
  // opens, on the stock as it is now, its quantity to be typed again. Go back: nothing changes (an item that can't be sold is asked about again next time)
  function answerChange(answer: "update" | "continue" | "excess" | "remove" | "change" | "back") {
    if (!asking) return;
    const { change, rest, go, stay } = asking;
    if (change.kind === "price") forgetPrice([change.productId]);
    // off the order, sold all the same: from now on it's any other product on this sale
    if (change.kind === "dropped" && answer === "continue") forgetDropped(change.productId);
    if (answer === "remove") {
      if (change.members && change.members.length > 1) takeOffOrder(change.members);
      else removeLine(change.productId);
      return askChanges(rest, go, true);
    }
    if (answer === "update") {
      const { productId, now } = change;
      setLines((all) =>
        all.map((l) =>
          l.productId === productId ? { ...l, newPrice: asField(now), belowCostOk: false } : l,
        ),
      );
      const pack = packsNow.get(productId);
      const cost = pack?.weightedAverageCost ?? null;
      if (
        cost !== null &&
        lineFigures(now, 1, pack?.gstPercent ?? 0).rate < Math.round(cost * 100)
      ) {
        setAsking(null);
        return openItem(productId);
      }
    }
    // No to what's past the order, or off it: it goes all the same, so its stock and price are asked about next
    if (answer === "continue" && (change.kind === "order" || change.kind === "dropped")) {
      if (change.kind === "order")
        setPastOk((all) => ({ ...all, [pastKey(change)]: pastSeen(change) }));
      const ids = change.members ?? [change.productId];
      const more = itemChanges((id) => ids.includes(id));
      return askChanges([...more.map((c) => ({ ...c, sent: change.sent })), ...rest], go, stay);
    }
    // (Update at Save: the total is another now, so the cart first, and what was received is asked again)
    if (answer === "continue" || answer === "update")
      return askChanges(rest, go, stay || (answer === "update" && go === "save"));
    if (answer === "excess") {
      if (takeExcess(change)) {
        askChanges(rest, go, true);
        return true;
      }
      setAsking(null);
      setOpening(change.productId);
      return;
    }
    setAsking(null);
    if (answer !== "change") return;
    // (an any-brand item of several brands: its own popup, with all of them)
    if (change.lineId && (change.members?.length ?? 0) > 1) {
      if (!onItems) {
        setTried(false);
        setAt("amount");
      }
      openChoices(change.lineId);
    } else setOpening(change.productId);
  }
  // what the cart has past the stock, or past what a godown holds, taken out of it. False when it's not clear which
  // godown's packs to take out: its card opens instead
  function takeExcess({ productId, kind, now, yours, godownId }: SaleChange) {
    const line = lines.find((l) => l.productId === productId);
    if (!line) return false;
    const parts = Object.entries(line.godowns).map(([id, v]) => [id, Number(v) || 0] as const);
    const quantity = kind === "godown" ? (Number(line.quantity) || 0) - (yours - now) : now;
    let left = parts.map(
      ([id, n]) =>
        [
          id,
          kind === "godown" ? (id === godownId ? now : n) : Math.min(n, heldNow(productId, id)),
        ] as const,
    );
    left = left.filter(([, n]) => n > 0);
    if (left.length === 1 && left[0]![1] > quantity) left = [[left[0]![0], quantity]];
    if (quantity <= 0) removeLine(productId);
    else if (left.reduce((a, [, n]) => a + n, 0) !== quantity) return false;
    else
      placeLine({
        ...line,
        quantity: String(quantity),
        godowns: Object.fromEntries(left.map(([id, n]) => [id, String(n)])),
      });
    return true;
  }
  // Yes to changing an item: the stock as it is now is read first (waiting for it, if it's being asked for), then its card
  // opens on it, its quantity to be typed again
  const [opening, setOpening] = useState<string | null>(null);
  useEffect(() => {
    if (opening === null || !settled) return;
    setOpening(null);
    readNow();
    setEmptyFor(opening);
    openItem(opening);
    // (once, when the stock is in)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opening, settled]);
  // an any-brand item's brands out of the cart (one the order waits for by name too keeps its own item's packs)
  const takeOffOrder = (ids: string[]) =>
    setLines((all) =>
      all.flatMap((l) => {
        if (!ids.includes(l.productId)) return [l];
        const own = Math.min(Number(l.quantity) || 0, namedLeft(l.productId));
        return own > 0
          ? [{ ...l, quantity: String(own), godowns: takeFrom(l.godowns, own), any: undefined }]
          : [];
      }),
    );
  // the order was completed or cancelled while this was filled in: nothing more can go on it. True when it was (said)
  const [askClosed, setAskClosed] = useState(false);
  function closedNow() {
    if (!order || liveOrder || !orderClosed) return false;
    setAskClosed(true);
    return true;
  }
  // Edit order, from a dispatch's summary at any stage: the order's edit form in this one's place (the phone's Back comes back too).
  // Saved: the items turn to the order as it is now; what's in the cart past it is asked about at Cart
  const [editingOrder, setEditingOrder] = useState(false);
  const [edited, setEdited] = useState(0);
  function openOrderEdit() {
    if (closedNow()) return;
    remember(current === "products" && othersOpen ? "others" : current);
    setEditingOrder(true);
    window.scrollTo({ top: 0 });
  }
  function closeOrderEdit(saved: boolean) {
    setEditingOrder(false);
    window.history.back();
    window.scrollTo({ top: 0 });
    if (saved) void refreshItems().then(() => setEdited((n) => n + 1));
  }
  useEffect(() => {
    if (edited === 0 || closedNow()) return;
    readNow();
    // (they changed the order themselves: nothing to tell)
    setMoves([]);
    // (once, when the order as edited has come)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edited]);
  // all answered: on with the form as it is now
  useEffect(() => {
    if (after.n === 0) return;
    if (after.go === "save") {
      // (an item came out, or its price or GST % changed: the new total on the cart first)
      if (after.stay) show(lines.length > 0 ? "amount" : "products");
      else void sendSale();
      return;
    }
    // what changed on the order meanwhile: told first
    if (moves.length > 0) return setTellMoves(true);
    if (lines.length === 0) {
      if (current !== "products") show("products");
      return;
    }
    if (!complete[current]) {
      if (!openLocked()) guide();
      return;
    }
    if (!after.stay) show(after.go);
    else if (current === "products") show("amount");
    // (once each time the questions are done)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [after]);
  // Cart, Next or Save tapped: the stock, prices and order are asked for again first (another sale may have taken some
  // since, whether or not its live update came), then it goes on with them all in, so what's asked about is right
  const [waiting, setWaiting] = useState<{ go: Go; fresh: boolean } | null>(null);
  async function readThen(go: Go) {
    if (waiting) return;
    setWaiting({ go, fresh: false });
    await refreshItems();
    setWaiting({ go, fresh: true });
  }
  useEffect(() => {
    if (!waiting?.fresh || !settled) return;
    setWaiting(null);
    if (waiting.go === "save") void saveNow();
    else leaveItemsNow(waiting.go);
    // (once, when they're in)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting, settled]);
  // on from the products or the cart: an item in a godown being counted first, then what changed meanwhile
  async function leaveItems(step: SaleStep) {
    if (lines.length === 0) return guide();
    // the cart's Next on a ₹0 bill: they say it all goes free before going on
    if (current === "amount" && !(await confirmFree())) return;
    await readThen(step);
  }
  function leaveItemsNow(step: SaleStep) {
    if (closedNow()) return;
    if (lines.length === 0) return guide();
    if (openLocked()) return;
    const list = changesNow();
    readNow();
    askChanges(list, step, false);
  }
  const onItems = current === "products" || current === "amount";
  // a stage picked on the summary: on from the items as Next
  function goTo(step: SaleStep) {
    // (Products on a dispatch: its order's items)
    if (step === "products" && othersOpen) return showItems(false);
    if (onItems && STEPS.indexOf(step) > index) void leaveItems(step);
    else show(step);
  }
  // an item at ₹0 not yet answered: Next opens its card with the free question, one at a time (Yes opens the next)
  const [askFreeFor, setAskFreeFor] = useState<string | null>(null);
  function askNextFree() {
    const id = lines.find((l) => parseAmount(l.newPrice) === 0 && !l.freeOk)?.productId ?? null;
    if (id === null) return false;
    setAskFreeFor(id);
    setCardFor(id);
    return true;
  }
  // answered Yes from Next: once its card closes, the next one (fresh from the cart); a card closed otherwise ends it
  const [chainFree, setChainFree] = useState(false);
  useEffect(() => {
    if (cardFor !== null || askFreeFor === null) return;
    const more = chainFree;
    setChainFree(false);
    if (!more || !askNextFree()) setAskFreeFor(null);
    // (as the card closes)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardFor, chainFree]);
  async function next() {
    if (onItems && askNextFree()) return;
    if (onItems) return leaveItems(STEPS[index + 1]!);
    if (!complete[current]) return guide();
    // the amount leaves an advance: they say it's one before going on
    if (current === "received" && !(await confirmAdvance())) return;
    show(STEPS[index + 1]!);
  }
  // cash or credit picked: either moves straight on to the customer (a chip-only card)
  function pickKind(next: "cash" | "credit") {
    if (next !== kind) {
      setKind(next);
      setGridTexts({});
      setGridModes({});
      // the customer stage starts again, nothing kept from before (only what an order gives); an exchange keeps its buyer
      if (!exchange) {
        setNewParty(emptyParty());
        setEditingCustomer(false);
        setSearchSaved(false);
        setBuyerName("");
        setBuyerPhone("");
        setBuyerEmail("");
        setAddresses([placeAddress()]);
        setCustomer(orderCustomer(next));
      }
    }
    show("customer");
  }
  // a dispatch on a sale order starts from who the order is for. A customer: picked already (and kept: the order is
  // theirs). A name kept on the order: someone new with the name, phone and address from the order filled in, for cash
  // as the buyer, on credit as a new customer (the admin's to add); the name stays the order's, the rest can be
  // changed, and one of ours with that phone can be used instead (the same person)
  const orderLocked = (!!order?.customer.partyId && !!orderLedger) || !!exchange?.customer;
  const orderBuyer = !!order && !order.customer.partyId;
  function orderCustomer(next: "cash" | "credit"): LedgerChoice {
    if (!order) return null;
    if (order.customer.partyId) return orderLedger ? { kind: "ledger", ledger: orderLedger } : null;
    if (next === "credit" && !isAdmin) return null;
    const at = order.deliveryAddress;
    const address: AddressDraft = at
      ? {
          ...emptyAddress(true),
          addressLine1: at.addressLine1,
          landmark: at.landmark,
          city: at.city,
          district: at.district,
          state: at.state,
          stateCode: at.stateCode as StateCode,
          postalCode: at.postalCode,
        }
      : emptyAddress(true);
    if (next === "cash") {
      setBuyerName(order.customer.name);
      setBuyerPhone(order.customer.phone ?? "");
      if (at) setAddresses([address]);
    } else {
      setNewParty({
        ...emptyParty(),
        name: order.customer.name,
        phone: order.customer.phone ?? "",
        addresses: [address],
      });
    }
    return { kind: "party" };
  }
  const walkIn = kind === "cash" && !buyerNeeded && !order && !searchSaved;
  function findSaved() {
    setSearchSaved(true);
    setCustomer(null);
  }
  useEffect(() => {
    if (walkIn && customer?.kind !== "party") setCustomer({ kind: "party" });
  }, [walkIn, customer]);

  // what the card still needs, once Next or Save was tapped
  const missingOf = (s: SaleStep) =>
    s === "products"
      ? lines.length === 0
        ? t("missing.products")
        : locked
          ? t("countingInCart", {
              product: locked.name,
              godown: locked.spot.name,
              kind: locked.spot.office ? "office" : "godown",
            })
          : t("missing.lines")
      : s === "amount"
        ? t("missing.amount")
        : s === "money"
          ? t("missing.kind")
          : s === "received"
            ? kind === "credit"
              ? tp("missing.creditDays")
              : received === 0
                ? t("missing.received")
                : t("missing.pan")
            : s === "source"
              ? // what's still to be placed, or (all placed) how an account got its part
                gridTotal < received
                ? t("missing.left", { amount: rupees(round2(received - gridTotal)) })
                : t("missing.into")
              : s === "details"
                ? t("missing.date")
                : kind === "credit" || customer?.kind !== "party"
                  ? t("missing.customer")
                  : !buyerOk
                    ? t("missing.buyer")
                    : sameAddress
                      ? t("sameAddress")
                      : t("missing.address");

  // leaving with something entered asks first (not after a save, which goes on to its own page)
  const { dialog: leaveDialog } = useLeaveGuard(
    !saved && !exchangeSaved && !(askClosed && orderClosed) && lines.length > 0,
    onDiscard,
  );

  // a cash buyer's typed address as the sale keeps it
  const typedAddress = (a: AddressDraft) => ({
    addressLine1: a.addressLine1.trim(),
    landmark: a.landmark.trim(),
    city: a.city.trim(),
    district: a.district.trim(),
    state: a.state.trim(),
    stateCode: a.stateCode!,
    postalCode: a.postalCode,
    gstin: a.gstin.trim() || null,
  });

  // Save tapped and still working: the button says so and can't be tapped again
  const [saving, setSaving] = useState(false);
  // what a failed save says on the card: the server's own words only where they say what to fix (a price below cost,
  // a godown being counted ...); anything else (a database error among them) a plain message, never its raw text
  function saveErrorOf(err: unknown) {
    const e = err as { data?: { code?: string }; message?: string };
    const code = e?.data?.code;
    return code === undefined
      ? t("errors.network")
      : code === "TOO_MANY_REQUESTS"
        ? t("errors.busy")
        : // the server's own words where they say what to fix (a price below cost, a godown being counted ...)
          (code === "BAD_REQUEST" || code === "CONFLICT" || code === "PRECONDITION_FAILED") &&
            e.message
          ? e.message
          : code === "NOT_FOUND"
            ? t("errors.gone")
            : t("errors.failed");
  }
  // Save: first what changed meanwhile (asked; back on the cart when an item came out or took a new price), then the
  // sale is sent
  const save = () => readThen("save");
  async function saveNow() {
    if (closedNow()) return;
    if (openLocked()) return;
    const list = changesNow();
    const gstMoved = lines.some((l) => {
      const p = packsNow.get(l.productId);
      return !!p && p.gstPercent !== packOf(l.productId)?.pack.gstPercent;
    });
    if (list.length === 0 && !gstMoved && linesOk) return sendSale();
    readNow();
    askChanges(list, "save", gstMoved);
  }
  async function sendSale() {
    if (!ready) {
      if (openLocked()) return;
      setAt(STEPS[firstOpen]!);
      return guide();
    }
    // someone new with the same name in the same town as one already added: asked first
    // (a phone or short name added there goes into the save and the form; Use them picks the saved one instead)
    const partyNow =
      kind === "credit" && customer?.kind === "party"
        ? await sameName.confirm(newParty, null, {
            onUse: (ledger) => setCustomer({ kind: "ledger", ledger }),
          })
        : newParty;
    if (!partyNow) return;
    setNewParty(partyNow);
    // an advance not yet said to be one (the amount changed after Next): asked here too
    if (!(await confirmAdvance())) return;
    setSaving(true);
    setSaveError(null);
    const items = lines.map((l, i) => ({
      productId: l.productId,
      quantity: Number(l.quantity),
      rateBeforeGst: figures[i]!.rate / 100,
      belowCostOk: l.belowCostOk ?? false,
      godowns: Object.entries(l.godowns)
        .filter(([, v]) => (Number(v) || 0) > 0)
        .map(([godownId, v]) => ({
          godownId,
          quantity: Number(v),
          beforeCount: isEarly(l.productId, godownId),
        })),
    }));
    // a cash buyer's addresses (as the customer form takes them): billed at the default one, and sent to the first
    // other one marked for shipping, else the same place
    const typedOnes = addresses.filter((a) => a.city.trim() !== "");
    const billAt = typedOnes.find((a) => a.isDefault) ?? typedOnes[0] ?? addresses[0]!;
    const shipAt =
      typedOnes.find((a) => a !== billAt && a.addressType === "shipping") ??
      typedOnes.find((a) => a !== billAt) ??
      billAt;
    // what every sale sends
    const base: SaleBase = {
      saveKey,
      dateTime: momentOf(day),
      remarks: remarks.trim() || null,
      vehicleNumber: vehicle || null,
      lines: items,
      discount: offPaise / 100,
      transportCharges: paise(transport) / 100,
      packingCharges: paise(packing) / 100,
      loadingCharges: paise(loadingCharges) / 100,
      kind: kind!,
    };
    const bankParts = gridAccs.map((p) => ({
      bankDetailsId: p.id,
      amount: p.amount,
      mode: p.mode!,
      referenceNumber: refOf(p.id, p.mode).trim() || null,
    }));
    // the sale as the server takes it
    const saleInput = {
      ...base,
      saleOrderId: order?.id ?? null,
      stockCountLineId: countLine,
      // the customer's balance as shown (an exchange's return changes it in the same save: not sent)
      customerBalanceSeen:
        !exchange && picked?.party && picked.balance ? balanceSeen(picked.balance) : null,
      // the picked customer's details as changed in Edit, saved with the sale
      customerEdit: customerEdit?.input ?? null,
      ...(kind === "cash"
        ? {
            cashAmount: gridPlaces[0]!.amount,
            // a customer picked: billed and sent to their own address; the TDS they deducted, and their PAN when
            // it wasn't saved
            customerLedgerId: customer?.kind === "ledger" ? customer.ledger.id : null,
            tdsDeducted: tdsIs,
            settleAmount: tdsIs && wanted > 0 ? wanted : null,
            advanceSetOff: setOff > 0,
            customerPan: panNeeded ? pan : null,
            bankParts,
            // someone new: their addresses, and their name and phone (typed, or needed from ₹50,000), kept on the sale
            ...(customer?.kind === "party"
              ? {
                  buyer:
                    buyerNeeded ||
                    orderBuyer ||
                    buyerName.trim() !== "" ||
                    buyerPhone !== "" ||
                    buyerEmail.trim() !== ""
                      ? { name: buyerName.trim(), phone: buyerPhone, email: buyerEmail.trim() }
                      : null,
                  shipTo: { address: typedAddress(shipAt) },
                  billToAddress: typedAddress(billAt),
                }
              : {}),
          }
        : {
            customerLedgerId: customer?.kind === "ledger" ? customer.ledger.id : null,
            newCustomer: customer?.kind === "party" ? partyInput(partyNow) : null,
            creditPeriodDays: creditDays === "" ? null : Number(creditDays),
          }),
    };
    try {
      // an exchange: the return and this sale together (what the return has over the bill paid back in cash), on to
      // the return's page
      if (exchange) {
        const r = await saveExchange({
          saveKey,
          // (the customer's balance as shown goes with the return, which is saved first)
          saleReturn: {
            ...exchange.saleReturn,
            customerBalanceSeen:
              picked?.party && picked.balance ? balanceSeen(picked.balance) : null,
            cashAmount: exchangePayBack,
            bankParts: [],
          },
          sale: { ...saleInput, saveKey: null },
        });
        router.replace(`/transaction/sale-return/${r.transactionId}`);
        return;
      }
      const sale = await saveSale(saleInput);
      // on to its success page; replace, so going back doesn't land on the filled form
      // a count's sale: its success card leads back to that count's day
      router.replace(
        `/transaction/sale/${sale.transactionId}${countCap ? `?countDay=${countCap.date}` : ""}`,
      );
    } catch (err) {
      setSaving(false);
      // their balance changed meanwhile: the new one taken, and told
      const now = balanceNowOf(err);
      if (now !== null && pickedLedger) {
        setBalanceMoved({ was: picked?.balance ? balanceSeen(picked.balance) : 0, now });
        setCustomer({ kind: "ledger", ledger: { ...pickedLedger, balance: asBalanceParts(now) } });
        return;
      }
      setSaveError(saveErrorOf(err));
    }
  }
  // the alert's one answer: back to Payment, to check it with the new balance
  function checkPayment() {
    setBalanceMoved(null);
    show("received");
  }

  return {
    t,
    tc,
    locale,
    isAdmin,
    loading,
    loadFailed,
    retryLoad,
    products: products ?? [],
    categories: categories ?? [],
    banks: banks ?? [],
    packOf,
    nameOf,
    godownsOf,
    isEarly,
    markEarly,
    askFor,
    setAskFor,
    emptyFor,
    setEmptyFor,
    sellable,
    browse,
    setBrowse,
    orderBrowse,
    setOrderBrowse,
    othersOpen,
    showItems,
    openOrderEdit,
    closeOrderEdit,
    editingOrder,
    anyLineOf,
    anyPart,
    ownPart,
    freeForAny,
    cartRows,
    productOf,
    itemLeft,
    onOrder: (productId: string) => onOrder(productId),
    askClosed: askClosed ? orderClosed : null,
    moves: tellMoves ? moves : [],
    // (going on to the cart or past it, with something more to send: the items can be seen first)
    closeMoves,
    choosing,
    setChoosing,
    openChoices,
    putChoices,
    order,
    orderLocked,
    orderBuyer,
    walkIn,
    findSaved,
    freeOf,
    orderPrice,
    lines,
    figures,
    putLine,
    removeLine,
    fixed,
    kept,
    countCap,
    cardFor,
    setCardFor,
    itemsTotal,
    discount,
    setDiscount: typeDiscount,
    transport,
    setTransport,
    packing,
    setPacking,
    loadingCharges,
    setLoadingCharges,
    grossTotal: grossPaise / 100,
    roundOff,
    total,
    taxable,
    buyerNeeded,
    kind,
    creditDays,
    setCreditDays,
    pickKind,
    gridPlaces,
    setGridText: (id: string, text: string) => setGridTexts((all) => ({ ...all, [id]: text })),
    setGridMode: (id: string, mode: BankMode | null) =>
      setGridModes((all) => ({ ...all, [id]: mode })),
    gridTotal,
    gridAccs,
    upiIdsOf,
    refs,
    setRefs,
    qrItems,
    customer,
    setCustomer,
    newParty,
    setNewParty,
    editingCustomer,
    customerEdit,
    setCustomerEdit,
    setEditingCustomer,
    matched,
    buyerName,
    setBuyerName,
    buyerPhone,
    setBuyerPhone,
    buyerEmail,
    setBuyerEmail,
    phoneOk,
    addresses,
    setAddresses,
    sameAddress,
    oldDue,
    dueNow,
    received,
    receivedText,
    typeReceived,
    accountBefore,
    setOff,
    advance,
    askingAdvance,
    askingFree,
    askFreeFor,
    setChainFree,
    tdsCan,
    tdsOnIt: tdsIs,
    flipTds,
    tdsAmount,
    panNeeded,
    pan,
    setPan,
    day,
    setDay,
    vehicle,
    setVehicle,
    remarks,
    setRemarks,
    sameNameDialog: sameName.dialog,
    tried,
    setTried,
    complete,
    steps: STEPS,
    current,
    index,
    reachable,
    summaryOpen,
    setSummaryOpen,
    missingOf,
    leaveDialog,
    show,
    goTo,
    askingChange: asking && {
      ...asking.change,
      product: asking.product,
      // an any-brand item of several brands: the item itself
      item:
        (asking.change.members?.length ?? 0) > 1
          ? (order?.lines.find((l) => l.id === asking.change.lineId) ?? null)
          : null,
    },
    answerChange,
    next,
    saveError,
    balanceMoved,
    checkPayment,
    saving: saving || creating || exchanging || waiting?.go === "save",
    // Cart or Next tapped, the stock being read
    checking: waiting !== null && waiting.go !== "save",
    save,
    exchange,
    exchangeWalkIn,
    exchangeIn,
    exchangePayBack,
  };
}

export type SaleEntryState = ReturnType<typeof useSaleEntryState>;

const SaleEntryContext = createContext<SaleEntryState | null>(null);
export const SaleEntryProvider = SaleEntryContext.Provider;

export function useSaleEntry() {
  const value = useContext(SaleEntryContext);
  if (!value) throw new Error("useSaleEntry is used outside SaleEntryProvider");
  return value;
}
