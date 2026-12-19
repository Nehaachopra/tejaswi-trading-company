"use client";

import { appOfUpi, type BankMode, upiFormatOk } from "@repo/trpc/client";
import { useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";

import { bankNameIn } from "~/lib/bank-names";
import { packLabel, rupees } from "~/lib/format";
import { parseAmount, unitsIn } from "~/lib/price";
import { useLeaveGuard } from "~/lib/use-leave-guard";
import { isNewName } from "~/providers/categories";
import { usePurchaseData, useReadBill } from "~/providers/purchase";
import { useCountLine } from "~/providers/stock-count";

import { indiaDay } from "../../account/balance";
import {
  draftInput as partyInput,
  draftOk as partyOk,
  emptyDraft as emptyParty,
  type PartyDraft,
} from "../../account/party/party-fields";
import { useSameNameConfirm } from "../../account/party/same-name";
import type { Pack, ProductGroup } from "../../product/products/product-tile";
import { productTitle } from "../../product/products/product-tile";
import type { LedgerChoice } from "../pickers/ledger-picker";
import { usePhoneMatches } from "../pickers/party-finder";
import { emptyLine, lineFigures, type OrderLine, settleLine } from "../order/new/state";
import { emptyAddress } from "../../account/party/party-fields";
import { GST_STATES, type StateCode } from "../../account/party/party-kinds";
import { refOkFor } from "../shared/bank-mode";
import type { Browse } from "../shared/product-lists/browse-products";
import type { OrderBrowse } from "../shared/product-lists/order-items";
import { type QrItem } from "../shared/qr-spot";
import { moveCard, useCardHistory } from "../shared/card-steps";
import { momentOf } from "../shared/form-basics";
import { type OrderMove, orderMovesOf } from "../shared/order-moves";
import { earlyKey, firstLocked, lockedPart } from "../shared/locked-godowns";
import { useNewProducts } from "../shared/new-products";
import { asBalanceParts, balanceNowOf, balanceSeen } from "../shared/balance-moved";
import type { RouterOutputs } from "@repo/trpc/client";

type BillItemModel = RouterOutputs["transactions"]["purchase"]["readBill"]["items"][number];

// the cards, in order: the cart, the amount (charges, a cash discount), cash or credit, who it's from, what's paid now
// (cash) or the credit period (credit), where it's paid from (cash, when something is), the supplier's bill, then the vehicle, remarks and Save.
// A plain purchase (not an arrival or a count's) starts on the bill instead, for Auto fill
export type PurchaseStep =
  "products" | "amount" | "money" | "supplier" | "paid" | "source" | "bill" | "details";
const ALL_STEPS: PurchaseStep[] = [
  "products",
  "amount",
  "money",
  "supplier",
  "paid",
  "source",
  "bill",
  "details",
];

const BILL_FIRST: PurchaseStep[] = ["bill", ...ALL_STEPS.filter((s) => s !== "bill")];

const round2 = (n: number) => Math.round(n * 100) / 100;

// a bill's item Auto fill read, waiting to go in the cart: one of our products, or one to add first (productId null
// until Add product makes it)
export type BillItem = { key: number; item: BillItemModel; productId: string | null };

// the supplier's own bill number: up to 16 letters, digits, / and -, as GST allows (as the server checks it)
export const BILL_NUMBER_MAX = 16;
export const billNumberOk = (v: string) => /^[A-Z0-9/-]{1,16}$/.test(v);
// the bill number may wait (goods before the bill: Bill pending); one typed must be right
export const billNumberFine = (v: string) => v === "" || billNumberOk(v);

// one pack size in the cart, as a purchase order's line: the cost per unit with GST, the cost before GST and with GST
// (each fills the others; `from` is the one typed last), how many, and how many go into each godown
// (`freeOk`: its ₹0 price was answered Yes, got free)
export type CartLine = OrderLine & { godowns: Record<string, string>; freeOk?: boolean };

// a godown and how many of a pack size it holds now, and whether it's being counted (locked)
export type GodownSpot = {
  godownId: string;
  name: string;
  held: number;
  counting: boolean;
  countingBy?: string | null;
  office?: boolean;
};

// the godowns' parts of a line, as numbers
export const placedOf = (line: Pick<CartLine, "godowns">) =>
  Object.values(line.godowns).reduce((a, v) => a + (Number(v) || 0), 0);

// an order's item of any brand being shared out among its brands: the brands added so far, the one whose card is
// open, and whether it was in the cart already. Nothing of it is in the cart until Add to cart
export type Choosing = {
  lineId: string;
  lines: CartLine[];
  brandFor: string | null;
  saved: boolean;
};

// everything the purchase form holds and works out. Made once in PurchaseEntry; every card reads it with
// usePurchaseEntry()
export function usePurchaseEntryState({
  isAdmin,
  onDiscard,
  arrival = false,
}: {
  isAdmin: boolean;
  onDiscard: () => void;
  // an arrival on a purchase order: its order's items first, the bill where it was
  arrival?: boolean;
}) {
  const t = useTranslations("transactions.purchase");
  const ts = useTranslations("transactions.sale");
  const tc = useTranslations("transactions.chat");
  const tpf = useTranslations("transactions.payment.form");
  const locale = useLocale();
  const router = useRouter();
  // ?countLine= (from a stock count's mismatch, purchase not recorded): saving resolves that count line
  const countLine = useSearchParams().get("countLine");
  const { countLine: counted } = useCountLine(countLine);
  // a purchase for a count's excess: only the counted pack size, into the counted godown, at most the excess left
  const countCap = counted?.kind === "purchase" ? counted : null;
  // a plain purchase starts on the bill (Auto fill); an arrival or a count's purchase keeps it near the end
  const billFirst = !arrival && !countLine;
  const sameName = useSameNameConfirm();
  const {
    products: savedProducts,
    categories,
    godowns,
    stock,
    sources,
    order: liveOrder,
    orderClosed,
    refreshItems,
    orderLedger,
    settled,
    loading,
    loadFailed,
    retryLoad,
    savePurchase,
    saving: creating,
    saved,
  } = usePurchaseData();

  // products added here (new ones, and inactive ones to make active) stay on the form till Save, which makes them
  const added = useNewProducts();
  const products = added.productsWith(savedProducts ?? []);

  // an order completed or cancelled while this was filled in stays as it was, till it's said (`closedNow`): it never turns into a
  // purchase of its own
  const [orderHad, setOrderHad] = useState(liveOrder);
  if (liveOrder && liveOrder !== orderHad) setOrderHad(liveOrder);
  const order = liveOrder ?? (orderClosed ? orderHad : null);
  // the answers
  const [lines, setLines] = useState<CartLine[]>([]);
  const [discount, setDiscount] = useState("");
  const [freight, setFreight] = useState("");
  const [packing, setPacking] = useState("");
  const [loadingCharges, setLoadingCharges] = useState("");
  const [otherCharges, setOtherCharges] = useState("");
  const [kind, setKind] = useState<"cash" | "credit" | null>(null);
  // the supplier, searched and picked, or someone new (their details typed on the card); a picked one's details
  // changed here (the admin's)
  const [supplier, setSupplier] = useState<LedgerChoice>(null);
  // Save refused because their balance changed (another purchase or payment of theirs saved first): it before and now,
  // told in an alert before going back to Payment
  const [balanceMoved, setBalanceMoved] = useState<{ was: number; now: number } | null>(null);

  const [newSupplier, setNewSupplier] = useState<PartyDraft>(() => emptyParty());
  const [editingSupplier, setEditingSupplier] = useState(false);
  // cash: Change on the new supplier's form turns to the search, to pick one already added
  const [cashSearch, setCashSearch] = useState(false);
  // an arrival on a purchase order is from the order's supplier: picked already, and kept (the order is theirs)
  const orderLocked = !!order && !!orderLedger;
  useEffect(() => {
    if (orderLedger) setSupplier({ kind: "ledger", ledger: orderLedger });
  }, [orderLedger]);
  // cash: what's paid now (any part of the bill), each place's part, how each bank paid and its reference
  const [paidText, setPaidText] = useState("");
  const [split, setSplit] = useState<Record<string, string>>({});
  const [bankModes, setBankModes] = useState<Record<string, BankMode | null>>({});
  const [bankRefs, setBankRefs] = useState<Record<string, string>>({});
  // credit: days until it's due, 30 unless changed (emptied: no set period)
  const [creditDays, setCreditDays] = useState("30");
  // the supplier's bill: its number, its day (which dates the purchase) and its photo or PDF, when attached now
  const [billNumber, setBillNumber] = useState("");
  // the bill's day: today until changed
  const [billDay, setBillDay] = useState(() => indiaDay(new Date()));
  const [billUrl, setBillUrl] = useState<string | null>(null);
  const [billBusy, setBillBusy] = useState(false);
  // the vehicle the goods came in and remarks
  const [vehicle, setVehicle] = useState("");
  const [remarks, setRemarks] = useState("");
  // made when the form opens: a second save with it (a retry after the connection dropped) gets the first one's result
  const [saveKey] = useState(() => crypto.randomUUID());
  const [saveError, setSaveError] = useState<string | null>(null);
  // Next or Save was tapped with something missing: what's missing shows in red
  const [tried, setTried] = useState(false);
  // Auto fill's reading of the bill (Gemini)
  const reader = useReadBill();

  // each pack size with its product, to find a line's name, photo and GST %
  const packs = new Map<string, { group: ProductGroup; pack: Pack }>();
  for (const group of products)
    for (const pack of group.packs) packs.set(pack.productId, { group, pack });
  // (one in the cart made inactive meanwhile still shows, as it was, till it's asked about)
  const active = new Set(packs.keys());
  const [known, setKnown] = useState<Record<string, { group: ProductGroup; pack: Pack }>>({});
  for (const { productId: id } of lines) if (!packs.has(id) && known[id]) packs.set(id, known[id]);
  const packOf = (id: string) => packs.get(id) ?? null;
  const nameOf = (id: string) => {
    const p = packOf(id);
    return p
      ? `${productTitle(p.group)} ${packLabel(p.pack.packSize, p.pack.packSizeCode, p.pack.packCount)}`
      : "";
  };
  // a pack size can be bought once it has a GST %
  const buyable = (p: Pack) => p.gstPercent != null;
  // an arrival on a purchase order: the order's line for a pack size, its own, or an open row (no brand) of its
  // sub-category and pack size, which any brand fills. A sub-category only a name yet (on a product added here) is
  // matched by its names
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
          (isNewName(group.subCategoryId)
            ? l.category.toLowerCase() === group.categoryName &&
              l.subCategory.toLowerCase() === group.subCategoryName
            : l.subCategoryId === group.subCategoryId) &&
          l.packSize === pack.packSize &&
          l.packSizeCode === pack.packSizeCode &&
          l.packCount === pack.packCount,
      ) ?? null
    );
  };
  // the order's any-brand item a product goes on, while the order still waits for some of it (one the order has by name: its own)
  type OrderItem = NonNullable<ReturnType<typeof orderLine>>;
  const openLineOf = (productId: string) => {
    const l = orderLine(productId);
    return l && l.productId === null && l.quantity > l.received ? l : null;
  };
  // an any-brand item's popup: opened from its card, or from one of its brands in the cart with all of them in it
  const [choosingNow, setChoosing] = useState<Choosing | null>(null);
  // (its item taken off the order meanwhile: closed)
  const choosing =
    choosingNow && order?.lines.some((l) => l.id === choosingNow.lineId) ? choosingNow : null;
  // the cart as it would be: while that popup is open, with the brands added there for it
  const cartNow = choosing
    ? [...lines.filter((l) => openLineOf(l.productId)?.id !== choosing.lineId), ...choosing.lines]
    : lines;
  // how many of a pack size the order still waits for (never more can come on it), and what one pack was ordered at
  // (with GST, before the order's discount, which goes in the Discount box instead; none agreed: nothing filled in)
  const orderLeft = (productId: string) => {
    const l = orderLine(productId);
    if (!l) return 0;
    // (an item of no brand may come as two brands: what the cart takes of the other one counts too)
    const others = cartNow.reduce(
      (a, c) =>
        c.productId !== productId && orderLine(c.productId)?.id === l.id
          ? a + (Number(c.quantity) || 0)
          : a,
      0,
    );
    return Math.max(0, l.quantity - l.received - others);
  };
  // more of an ordered pack size in the cart than the order still waits for (the order changed, or more came, meanwhile)
  const pastOrder = (l: CartLine) =>
    orderLine(l.productId) !== null && (Number(l.quantity) || 0) > orderLeft(l.productId);
  const orderCost = (productId: string) => {
    const l = orderLine(productId);
    return l && l.total !== null && l.quantity > 0
      ? String(round2((l.total + l.orderDiscountShare) / l.quantity))
      : "";
  };
  // every active godown, with how many of a pack size it holds now
  const spotsOf = (productId: string): GodownSpot[] =>
    (godowns ?? []).map((g) => {
      const held =
        stock
          ?.find((s) => s.godownId === g.id)
          ?.products.flatMap((p) => p.packs)
          .find((p) => p.productId === productId)?.quantity ?? 0;
      return {
        godownId: g.id,
        name: g.godownName,
        held,
        counting: g.beingCounted,
        countingBy: g.countingBy,
        office: g.type === "office",
      };
    });

  // how many of each pack size there are now, in every godown together
  const held = useMemo(() => {
    const all = new Map<string, number>();
    for (const g of stock ?? [])
      for (const p of g.products)
        for (const k of p.packs) all.set(k.productId, (all.get(k.productId) ?? 0) + k.quantity);
    return all;
  }, [stock]);
  const heldNow = (productId: string) => held.get(productId) ?? 0;

  // the cart, worked out
  const figures = lines.map((l) => {
    const p = packOf(l.productId)?.pack;
    return lineFigures(l, p ? unitsIn(p) : 1, p?.gstPercent ?? null);
  });
  const itemsPaise = figures.reduce((a, f) => a + f.total, 0);
  const itemsTotal = itemsPaise / 100;
  const paise = (v: string) => Math.round((parseAmount(v) ?? 0) * 100);
  // the charges, each typed with GST in it (taken out at the highest GST rate among the items, as the server does)
  const chargesPaise =
    paise(freight) + paise(packing) + paise(loadingCharges) + paise(otherCharges);
  // the bill before the cash discount, the discount (never more than the bill), then the total, to the
  // paise
  const grossPaise = itemsPaise + chargesPaise;
  const offPaise = Math.min(paise(discount), grossPaise);
  const figuredPaise = grossPaise - offPaise;
  const total = figuredPaise / 100;

  // the Discount box fills itself, again whenever the cart or a charge changes, until a discount is typed (then it's
  // left as typed): an arrival on a purchase order's discount for what's arriving now (each item's share, by the part
  // of it that comes), and the paise of what's left, so the total comes to whole rupees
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
  const orderOff = Math.min(orderOffPaise, grossPaise);
  const autoOffPaise = orderOff + ((grossPaise - orderOff) % 100);
  useEffect(() => {
    if (!discountTyped) setDiscount(autoOffPaise > 0 ? String(autoOffPaise / 100) : "");
  }, [autoOffPaise, discountTyped]);

  // the bill amount changed (an item, a charge or the discount): the payment starts again (what's paid, where from, and
  // the advance asked about)
  const totalSeen = useRef(total);
  useEffect(() => {
    if (totalSeen.current === total) return;
    totalSeen.current = total;
    setPaidText("");
    clearSources();
    setAdvanceOk(null);
  }, [total]);
  function clearSources() {
    setSplit({});
    setBankModes({});
    setBankRefs({});
  }
  // change the cart: put one in (or change it, from the product card), or take it out
  // (with the order's item each one went on, as it was then: if the order loses it or is cut, it's asked about)
  const [wentOn, setWentOn] = useState<Record<string, OrderItem | null>>({});
  const noteItems = (ids: string[]) => {
    setWentOn((all) => ({ ...all, ...Object.fromEntries(ids.map((id) => [id, orderLine(id)])) }));
    setKnown((all) => ({
      ...all,
      ...Object.fromEntries(ids.flatMap((id) => (packs.has(id) ? [[id, packs.get(id)!]] : []))),
    }));
  };
  const putLine = (line: CartLine) => {
    noteItems([line.productId]);
    setLines((all) =>
      all.some((l) => l.productId === line.productId)
        ? all.map((l) => (l.productId === line.productId ? line : l))
        : [...all, line],
    );
  };
  // (the counted item stays in the cart: its cost and quantity can still change)
  const kept = (productId: string) => countCap?.productId === productId;
  const removeLine = (productId: string) =>
    setLines((all) => all.filter((l) => l.productId !== productId || kept(productId)));
  // an any-brand item's brands go in the cart, each in its place (none: all of them come out)
  const putChoices = (lineId: string, chosen: CartLine[]) => {
    noteItems(chosen.map((l) => l.productId));
    setLines((all) => [
      ...all.flatMap((l) =>
        openLineOf(l.productId)?.id === lineId
          ? chosen.filter((c) => c.productId === l.productId)
          : [l],
      ),
      ...chosen.filter((c) => !all.some((l) => l.productId === c.productId)),
    ]);
  };
  const openChoices = (lineId: string, brandFor: string | null = null) => {
    const chosen = lines.filter((l) => openLineOf(l.productId)?.id === lineId);
    setChoosing({ lineId, lines: chosen, brandFor, saved: chosen.length > 0 });
  };
  // the product card over the page: the pack size being added or changed. A brand of an order's any-brand item: that
  // item's popup, with all its brands
  const [cardFor, setCardOpen] = useState<string | null>(null);
  const setCardFor = (productId: string | null) => {
    const open = productId ? openLineOf(productId) : null;
    if (open) openChoices(open.id);
    else setCardOpen(productId);
  };
  // the same, on to that brand's own card (one to be put right, or just made)
  const openItem = (productId: string) => {
    const open = openLineOf(productId);
    if (open) openChoices(open.id, productId);
    else setCardOpen(productId);
  };
  // the products stages' picks in the filters, and whether an arrival is on Add other products
  const [browse, setBrowse] = useState<Browse>({
    categoryId: null,
    subCategoryId: null,
    brand: null,
  });
  const [orderBrowse, setOrderBrowse] = useState<OrderBrowse>({
    category: null,
    sub: null,
    brand: null,
  });
  const [othersOpen, setOthersOpen] = useState(false);
  // packs said to have been unloaded into a godown before its count began (pack size | godown), and the card that
  // opens asking it
  const [early, setEarly] = useState<Set<string>>(() => new Set());
  const markEarly = (productId: string, godownId: string) =>
    setEarly((was) => new Set(was).add(earlyKey(productId, godownId)));
  const isEarly = (productId: string, godownId: string) => early.has(earlyKey(productId, godownId));
  const [askFor, setAskFor] = useState<string | null>(null);

  // the supplier picked: their ledger, what we owe them from before (their account in credit) and an advance already
  // with them (in debit: we paid before the goods came). Staff see no balances, so neither is worked out for them
  const picked = supplier?.kind === "ledger" ? supplier.ledger : null;
  const pickedId = picked?.id ?? null;
  const oldDue = picked?.balance?.today.side === "credit" ? picked.balance.today.amount : 0;
  const heldAdvance = picked?.balance?.today.side === "debit" ? picked.balance.today.amount : 0;
  // what their account had before this purchase, an advance or else the old due (₹0 too). Staff see no balances: "–"
  const accountBefore = {
    kind: heldAdvance > 0 ? ("advance" as const) : ("due" as const),
    amount: heldAdvance > 0 ? heldAdvance : oldDue,
    unknown: !!picked && !picked.balance,
  };
  // an advance with them comes off the bill in cash, as much as the bill takes (on credit it stays with them)
  const setOff = kind === "cash" ? Math.min(heldAdvance, total) : 0;
  // what's left of this bill after the advance, and all that's due with the older dues
  const billLeft = round2(total - setOff);
  const dueNow = round2(oldDue + billLeft);
  // what's paid now: any part of what's due or more. It goes to the older dues first, then this bill; anything past
  // both is an advance with them, when their balance is known: a new supplier's is (nothing owed yet), staff don't see
  // one of ours
  const paid = parseAmount(paidText) ?? 0;
  const balanceKnown = supplier?.kind === "party" || !!picked?.balance;
  const advance = balanceKnown && paid > dueNow ? round2(paid - dueNow) : 0;
  // an advance in it: asked once before going on ("Did you pay ₹X as advance?"); asked again if the advance changes
  const [advanceOk, setAdvanceOk] = useState<number | null>(null);
  const [askingAdvance, setAskingAdvance] = useState<((go: boolean) => void) | null>(null);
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
  // someone else picked: what's paid starts again
  useEffect(() => {
    setPaidText("");
  }, [pickedId]);
  // what's paid changed: where it's paid from starts again
  useEffect(() => clearSources(), [paid]);

  // credit: a new supplier's phone that someone already has shows them instead
  const matches = usePhoneMatches(newSupplier.phone, "customer");
  const matched = supplier?.kind === "party" && matches.length > 0 ? matches[0]! : null;

  // cash: cash and every bank account, each never more than it holds (staff don't see it, so it isn't
  // checked here; the server does)
  const cashHeld = sources?.cash ?? null;
  const placeList = [
    { id: "cash", held: cashHeld },
    ...(sources?.banks ?? []).map((b) => ({ id: b.id, held: b.available })),
  ];
  const places = placeList.map((p) => {
    const b = sources?.banks.find((x) => x.id === p.id);
    return {
      id: p.id,
      name: p.id === "cash" ? tc("cash") : b ? bankNameIn(b.bankName, locale) : "",
      sub: p.id === "cash" ? null : `••${b?.last4 ?? ""}`,
      held: p.held,
      text: split[p.id] ?? "",
      amount: Number(split[p.id]) || 0,
      mode: p.id === "cash" ? null : (bankModes[p.id] ?? null),
    };
  });
  const splitTotal = round2(places.reduce((sum, p) => sum + p.amount, 0));
  // the most that can be paid now: what cash and every bank account hold together (unknown to staff: the server checks)
  const payCap = places.every((p) => p.held !== null)
    ? round2(places.reduce((sum, p) => sum + Math.max(0, p.held!), 0))
    : null;
  const placesUsed = places.filter((p) => p.amount > 0);
  const bankIdsUsed = placesUsed.filter((p) => p.id !== "cash").map((p) => p.id);
  // the sources add up to what's paid, none past what it holds, and every account says how it paid
  const splitOk =
    splitTotal === paid &&
    places.every((p) => p.held === null || p.amount <= p.held) &&
    bankIdsUsed.every((id) => !!bankModes[id] && refOkFor(bankModes[id]!, bankRefs[id] ?? ""));
  // a source put in (or changed), and one taken out. By UPI, the supplier's UPI ID typed with it is kept too
  function putSource(id: string, part: { amount: number; mode: BankMode | null; ref: string }) {
    setSplit((all) => ({ ...all, [id]: String(part.amount) }));
    setBankModes((all) => ({ ...all, [id]: part.mode }));
    setBankRefs((all) => ({ ...all, [id]: part.ref }));
    if (part.mode === "upi" && typedUpiOk) {
      setUpiLeft(true);
      setUpiEditing(false);
    }
  }
  function clearSource(id: string) {
    setSplit((all) => ({ ...all, [id]: "" }));
    setBankModes((all) => ({ ...all, [id]: null }));
    setBankRefs((all) => ({ ...all, [id]: "" }));
  }

  // an account paying by UPI, as in a payment: the supplier's UPI ID (the one saved on them, or typed for a new one)
  // fills the box; with none, it's asked in the card (it may be left empty), and a new one is kept on them with the
  // purchase. Once there's one, each card paying by UPI shows the supplier's QR, the ID above it with a pen
  const savedUpis = (
    picked ? (picked.party?.upiIds ?? []) : newSupplier.upiIds.map((u) => u.upiId.trim())
  )
    .map((u) => u.toLowerCase())
    .filter((u) => upiFormatOk(u));
  const [typedUpi, setTypedUpi] = useState("");
  const [upiLeft, setUpiLeft] = useState(false);
  const [upiEditing, setUpiEditing] = useState(false);
  const typedUpiShapeOk = upiFormatOk(typedUpi.trim());
  // one saved on them is taken as it is; a typed one must have a handle a UPI app gives out
  const typedUpiOk =
    typedUpiShapeOk &&
    (appOfUpi(typedUpi) !== null || savedUpis.includes(typedUpi.trim().toLowerCase()));
  const asksUpi =
    kind === "cash" && !!supplier && bankIdsUsed.some((id) => bankModes[id] === "upi");
  // it may be left empty, but one typed must be right (or cleared) before going on: never dropped without a word
  const upiTypedBad = asksUpi && typedUpi.trim() !== "" && !typedUpiOk;
  // kept: saved on them, or typed and Saved; the box then goes, and the ID shows above the QR with its pen
  const upiKept =
    !upiEditing && typedUpiOk && (upiLeft || savedUpis.includes(typedUpi.trim().toLowerCase()));
  // another supplier, or their saved UPI IDs changed: the box starts with their saved one, or empty
  const savedUpiKey = `${pickedId ?? supplier?.kind ?? ""}|${savedUpis.join()}`;
  useEffect(() => {
    setTypedUpi(savedUpis[0] ?? "");
    setUpiLeft(false);
    setUpiEditing(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the supplier or their saved UPI IDs change
  }, [savedUpiKey]);
  // a QR in each card paying by UPI, for the supplier's UPI ID
  const supplierName = picked ? (picked.party?.name ?? picked.name) : newSupplier.name.trim();
  const qrItems: QrItem[] =
    !asksUpi || !typedUpiOk
      ? []
      : placesUsed
          .filter((p) => p.mode === "upi")
          .map((p) => ({
            key: p.id,
            title: `${p.name} ${p.sub ?? ""}`.trim(),
            upiIds: [typedUpi.trim().toLowerCase()],
            payee: supplierName,
            amount: p.amount,
          }));
  // an item in the cart with packs placed in a godown being counted now: Next stops and names it (opening it resets it)
  const locked = firstLocked(
    lines.map((l) => ({
      id: l.productId,
      name: nameOf(l.productId),
      spot: lockedPart(l.godowns, spotsOf(l.productId), (g) => isEarly(l.productId, g)),
    })),
  );
  // when each card is filled in
  const linesOk =
    !locked &&
    lines.length > 0 &&
    lines.every((l) => {
      const q = Number(l.quantity) || 0;
      // an ordered pack size: never more than the order still waits for
      return parseAmount(l[l.from]) !== null && q >= 1 && placedOf(l) === q && !pastOrder(l);
    });
  const amountOk = (paid > 0 || setOff > 0 || total === 0) && (payCap === null || paid <= payCap);
  const sourceOk = kind === "credit" || paid === 0 || (splitOk && !upiTypedBad);
  const complete: Record<PurchaseStep, boolean> = {
    products: linesOk,
    // (a count's purchase skips the products card: its items are checked here)
    amount: linesOk,
    money: kind !== null,
    supplier:
      (supplier?.kind === "ledger" && !!supplier.ledger.party?.city) ||
      (supplier?.kind === "party" && !matched && partyOk(newSupplier, true)),
    // cash: something paid (or the advance set off), then (Source beside it) all of it with a source; credit: a period
    // or none
    paid: kind === "credit" ? creditDays === "" || Number(creditDays) <= 365 : amountOk && sourceOk,
    source: sourceOk,
    bill: billNumberFine(billNumber) && !billBusy && !reader.reading,
    details: billDay !== "",
  };
  // a count's purchase starts on the cart: no products card. Source is part of Payment: never a stage of its own
  const STEPS = (billFirst ? BILL_FIRST : ALL_STEPS).filter(
    (s) => !(s === "products" && countLine) && s !== "source",
  );
  const [at, setAt] = useState<PurchaseStep>(countLine ? "amount" : billFirst ? "bill" : "products");
  // a count's purchase: the counted item put in once it's known, the whole excess left, all into the counted godown,
  // its card open for the cost; the bill dated the count's day
  const countFilled = useRef(false);
  useEffect(() => {
    if (!countCap || countFilled.current) return;
    countFilled.current = true;
    const q = String(countCap.quantity);
    setLines([
      { ...emptyLine(countCap.productId), quantity: q, godowns: { [countCap.godownId]: q } },
    ]);
    setBillDay(countCap.date);
    setCardOpen(countCap.productId);
  }, [countCap]);
  // (nothing is paid any more: back on Payment)
  const current = STEPS.includes(at) ? at : "paid";
  const index = STEPS.indexOf(current);
  const firstOpen = STEPS.findIndex((s) => !complete[s]);
  const ready = firstOpen === -1;
  const reachable = (s: PurchaseStep) => STEPS.indexOf(s) <= (ready ? STEPS.length - 1 : firstOpen);
  // phones: the summary folded into a bar above the card
  const [summaryOpen, setSummaryOpen] = useState(false);

  // the phone's Back goes to the card before
  const remember = useCardHistory<PurchaseStep | "others">(
    countLine ? "amount" : billFirst ? "bill" : "products",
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
  function show(step: PurchaseStep) {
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
  // an arrival's products: on to Add other products (`others`), or back to the order's items, moving as any stage does
  // the alert's one answer: back to Payment, to check it with the new balance
  function checkPayment() {
    setBalanceMoved(null);
    show("paid");
  }
  function showItems(others: boolean) {
    moveCard(() => {
      setTried(false);
      setOthersOpen(others);
      setAt("products");
    }, !others);
    remember(others ? "others" : "products");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  // a stage picked on the summary (Products on an arrival: its order's items)
  function goTo(step: PurchaseStep) {
    if (step === "products" && othersOpen) showItems(false);
    // (on from the items as Next)
    else if (onItems && STEPS.indexOf(step) > index) void readThen(step);
    else show(step);
  }
  // the order was completed or cancelled while this was filled in: nothing more can come on it. True when it was (said)
  const [askClosed, setAskClosed] = useState(false);
  function closedNow() {
    if (!order || !orderClosed) return false;
    setAskClosed(true);
    return true;
  }
  // Edit order, from an arrival's summary at any stage: the order's edit form in this one's place (the phone's Back comes back
  // too). Saved: the items turn to the order as it is now, the cart kept; what's in it past the order is stopped at Next
  const [editingOrder, setEditingOrder] = useState(false);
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
    // (they changed it themselves: what was added isn't told)
    if (saved) void refreshItems().then(() => setTold(null));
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
    if (!(current === "products" || current === "amount")) setAt("amount");
    openItem(locked.id);
    setAskFor(locked.id);
    return true;
  }
  // ---- a product or an arrival's order changed while this was filled in: asked at Cart, the cart's Next and Save, one after another

  // the order as it was last told: what there's more of since is told next (null: told as it is now)
  const [told, setTold] = useState<typeof order>(null);
  useEffect(() => {
    if (!told && order && settled) setTold(order);
  }, [told, order, settled]);

  // what the cart has that the order doesn't wait for any more. `dropped`: its item was taken off the order; `past`: more
  // than it still waits for (cut, or come on another purchase: `received`). `inactive`: switched off on the products
  // page. `members`: the cart's products on that item
  type OrderChange = {
    kind: "inactive" | "dropped" | "past";
    members: string[];
    item: OrderItem | null;
    was: number;
    now: number;
    yours: number;
    received: number;
  };
  const toCome = (l: OrderItem) => Math.max(0, l.quantity - l.received);
  function orderChange(): OrderChange | null {
    // (a counted item can't come out: the save says it)
    const off = lines.find((l) => !active.has(l.productId) && !kept(l.productId));
    if (off)
      return {
        kind: "inactive",
        members: [off.productId],
        item: null,
        was: 0,
        now: 0,
        yours: Number(off.quantity) || 0,
        received: 0,
      };
    if (!order) return null;
    for (const l of lines) {
      const before = wentOn[l.productId];
      const item = orderLine(l.productId);
      if (!item) {
        if (!before) continue;
        return {
          kind: "dropped",
          members: [l.productId],
          item: before,
          was: toCome(before),
          now: 0,
          yours: Number(l.quantity) || 0,
          received: 0,
        };
      }
      const on = lines.filter((c) => orderLine(c.productId)?.id === item.id);
      const yours = on.reduce((a, c) => a + (Number(c.quantity) || 0), 0);
      const now = toCome(item);
      if (yours > now)
        return {
          kind: "past",
          members: on.map((c) => c.productId),
          item,
          was: before ? toCome(before) : now,
          now,
          yours,
          received: before && item.received > before.received ? item.received : 0,
        };
    }
    return null;
  }

  // Cart, Next or Save: the products and the order are read again first, then what changed is asked, then on to the stage or
  // the save. `stay`: an item came out or went in, so the cart is looked at first
  type Go = { to: PurchaseStep | "save"; stay: boolean };
  const [waiting, setWaiting] = useState<(Go & { fresh: boolean; total: number }) | null>(null);
  const [asking, setAsking] = useState<(Go & { change: OrderChange }) | null>(null);
  const [moves, setMoves] = useState<OrderMove<OrderItem>[]>([]);
  const [going, setGoing] = useState<Go>({ to: "amount", stay: false });
  // the items to add, their cards still to open (null: none being added)
  const [adding, setAdding] = useState<string[] | null>(null);
  async function readThen(to: Go["to"]) {
    if (waiting) return;
    setWaiting({ to, stay: false, fresh: false, total });
    await refreshItems();
    setWaiting({ to, stay: false, fresh: true, total });
  }
  useEffect(() => {
    if (!waiting?.fresh || !settled) return;
    setWaiting(null);
    // (a GST % changed: the new total on the cart first)
    askOrder({ to: waiting.to, stay: waiting.to === "save" && waiting.total !== total });
    // (once, when the order is in)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting, settled]);
  function askOrder({ to, stay }: Go) {
    if (closedNow()) return;
    const change = orderChange();
    if (change) return setAsking({ change, to, stay });
    if (to === "save") {
      if (stay) show(lines.length > 0 ? "amount" : "products");
      else void sendPurchase();
      return;
    }
    const more = told && order ? orderMovesOf(told, order, toCome) : [];
    setTold(order);
    if (more.length > 0) {
      setGoing({ to, stay });
      return setMoves(more);
    }
    if (lines.length === 0) {
      if (current !== "products") show("products");
      return;
    }
    if (!complete[current]) {
      if (!openLocked()) guide();
      return;
    }
    if (!stay) show(to);
    else if (current === "products") show("amount");
  }
  // on again once the cart is as answered
  const [again, setAgain] = useState<Go | null>(null);
  useEffect(() => {
    if (!again) return;
    setAgain(null);
    askOrder(again);
    // (once each time)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [again]);
  // Yes: it comes out, or with some still to come its popup (or card) opens, to bring it down. No: one off the order is
  // bought all the same, as any other product; one past it stays in the cart, and so does the form
  function answerChange(yes: boolean) {
    if (!asking) return;
    const { change, to, stay } = asking;
    setAsking(null);
    if (change.kind === "past" && !yes) return;
    if (change.kind === "past" && change.now > 0) {
      if (!(current === "products" || current === "amount")) setAt("amount");
      return setCardFor(change.members[0]!);
    }
    setWentOn((all) => ({ ...all, ...Object.fromEntries(change.members.map((id) => [id, null])) }));
    if (yes) setLines((all) => all.filter((l) => !change.members.includes(l.productId)));
    setAgain({ to, stay: stay || yes });
  }
  // what was added to the order: none to add, on to where Cart or Next was going; else each one's card in turn
  function closeMoves(add: string[]) {
    setMoves([]);
    if (add.length > 0) setAdding(add);
    else setAgain(going);
  }
  // each card as the one before closes (added or not); then the cart, to see the new total
  useEffect(() => {
    if (!adding || cardFor !== null || choosing) return;
    const [id, ...rest] = adding;
    if (id === undefined) {
      setAdding(null);
      setAgain({ ...going, stay: true });
      return;
    }
    setAdding(rest);
    const item = order?.lines.find((l) => l.id === id);
    if (item?.productId === null) openChoices(id);
    else if (item?.productId && packOf(item.productId)) setCardFor(item.productId);
    // (as a card closes, or the next comes up)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adding, cardFor, choosing]);
  const onItems = current === "products" || current === "amount";
  // a ₹0 bill from the discount (free items were asked about at Add): asked at Cart's Next whether it all came free
  const [askingFree, setAskingFree] = useState<((go: boolean) => void) | null>(null);
  function confirmFree() {
    if (total !== 0 || offPaise === 0) return Promise.resolve(true);
    return new Promise<boolean>((answer) =>
      setAskingFree(() => (go: boolean) => {
        setAskingFree(null);
        // No: the discount box empties (it was what took the bill to ₹0), and the cart stays
        if (!go) typeDiscount("");
        answer(go);
      }),
    );
  }
  // what one pack costs now, with GST (its weighted average cost; null before any was bought)
  const weightedCostGst = (p: Pack) =>
    p.weightedAverageCost != null
      ? round2(p.weightedAverageCost * (1 + (p.gstPercent ?? 0) / 100))
      : null;
  // an item at ₹0 not yet answered: Next opens its card with the free question, one at a time (Yes opens the next)
  const [askFreeFor, setAskFreeFor] = useState<string | null>(null);
  const unansweredFree = () =>
    lines.find((l) => parseAmount(l[l.from]) === 0 && !l.freeOk)?.productId ?? null;
  function askNextFree() {
    const id = unansweredFree();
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
    if (closedNow()) return;
    if (onItems && askNextFree()) return;
    if (onItems && lines.length > 0 && current === "amount" && !(await confirmFree())) return;
    if (onItems) return lines.length === 0 ? guide() : readThen(STEPS[index + 1]!);
    if (!complete[current]) return guide();
    // what's paid leaves an advance: they say it's one before going on
    if (current === "paid" && !(await confirmAdvance())) return;
    show(STEPS[index + 1]!);
  }
  // cash or credit picked: either moves straight on to the supplier (a chip-only card)
  function pickKind(next: "cash" | "credit") {
    if (next !== kind) {
      setKind(next);
      setPaidText("");
      // the supplier stage starts again, nothing kept from before (an arrival keeps the order's supplier)
      if (!orderLocked) {
        setEditingSupplier(false);
        setCashSearch(false);
        // an arrival on an order kept by name (not yet a supplier): a new supplier's details straight away, its name
        // and phone filled in from the order
        if (order && order.party.id === null) {
          setSupplier({ kind: "party" });
          setNewSupplier({ ...emptyParty(), name: order.party.name, phone: order.phone ?? "" });
        }
        // the supplier Auto fill found on the bill: kept, whichever is picked
        else if (billSupplier) {
          setSupplier(billSupplier.choice);
          setNewSupplier(billSupplier.draft);
        }
        // cash, the admin's: no search, a new supplier's details straight away (nothing filled in)
        else if (next === "cash" && isAdmin) {
          setSupplier({ kind: "party" });
          setNewSupplier(emptyParty());
        } else {
          setSupplier(null);
          setNewSupplier(emptyParty());
        }
      }
    }
    show("supplier");
  }

  // cash, the admin's: the supplier stage is only the new supplier's details (no search). One of ours picked (Use on a
  // phone they already have): shown as picked, with the search behind Change
  const cashNew =
    kind === "cash" && isAdmin && !orderLocked && !cashSearch && supplier?.kind !== "ledger";

  // ---- Auto fill: the bill read by Gemini fills what's empty on the form (nothing typed is changed)

  const [readError, setReadError] = useState<string | null>(null);
  // the supplier it found (one of ours, or someone new with the bill's details), kept when cash or credit is picked
  const [billSupplier, setBillSupplier] = useState<{ choice: LedgerChoice; draft: PartyDraft } | null>(null);
  // the bill's items, in the bill's order: on the products stage, a card each till it's in the cart (as an order's items)
  const [billQueue, setBillQueue] = useState<BillItem[]>([]);
  // a new one just made by Add product (or brought back): its own card next
  const setBillProduct = (key: number, productId: string) =>
    setBillQueue((q) => q.map((b) => (b.key === key ? { ...b, productId } : b)));
  // what a bill's item's card opens with: the bill's price before GST and how many
  const billSeedOf = (productId: string) => {
    const b = billQueue.find((x) => x.productId === productId);
    const found = packOf(productId);
    return b && found ? billLine(b.item, productId, found.pack) : null;
  };
  // a cart line for a bill's item: its price before GST and how many, the godowns left to place
  const billLine = (item: BillItemModel, productId: string, pack: Pack): CartLine => ({
    ...settleLine(
      {
        ...emptyLine(productId),
        price: item.rateBeforeGst !== null ? String(item.rateBeforeGst) : "",
        from: "price",
        quantity: String(item.quantity ?? 1),
      },
      unitsIn(pack),
      pack.gstPercent,
    ),
    godowns: {},
  });
  async function autoFill() {
    if (!billUrl || reader.reading) return;
    setReadError(null);
    const { bill, error } = await reader.read(billUrl);
    if (!bill) return setReadError(error || t("autoFill.failed"));
    // the seller on it is our own business: nothing filled in as the supplier, and said under Auto fill
    if (bill.ours) setReadError(t("autoFill.ours"));
    // the bill's number and day, each only when nothing else is there (a day ahead of today is left out)
    if (!billNumber && bill.billNumber) setBillNumber(bill.billNumber);
    if (bill.billDate && bill.billDate <= indiaDay(new Date())) setBillDay(bill.billDate);
    // the charges and the discount, where empty
    const fill = (v: string, set: (v: string) => void, n: number | null) => {
      if (v === "" && n !== null && n > 0) set(String(n));
    };
    fill(freight, setFreight, bill.freight);
    fill(packing, setPacking, bill.packing);
    fill(loadingCharges, setLoadingCharges, bill.loading);
    fill(otherCharges, setOtherCharges, bill.other);
    if (!discountTyped && bill.discount !== null && bill.discount > 0) typeDiscount(String(bill.discount));
    // the items, each card to open in turn: ours (one in the cart already, or twice on the bill, once), and the rest to
    // add first (staff can't add a product: only ours)
    const seen = new Set(lines.map((l) => l.productId));
    const queue = bill.items.flatMap((item, i): BillItem[] => {
      const ours = item.productId && packOf(item.productId) ? item.productId : null;
      if (ours ? seen.has(ours) : !isAdmin) return [];
      if (ours) seen.add(ours);
      return [{ key: Date.now() + i, item, productId: ours }];
    });
    setBillQueue(queue);
    // the supplier, when none is picked yet: one of ours (by GSTIN, phone or name), else a new one with the bill's details
    if (!supplier && !orderLocked) {
      const s = bill.supplier;
      const ledger = s.partyId ? await reader.supplierOf(s.partyId) : null;
      const stateCode = GST_STATES.find(([code]) => code === s.gstin.slice(0, 2))?.[0] as StateCode | undefined;
      const draft: PartyDraft = {
        ...emptyParty(),
        // (a name takes letters and spaces only)
        name: s.name.replace(/[^A-Za-z ]/g, " ").replace(/\s+/g, " ").trim(),
        phone: s.phone,
        addresses: [
          {
            ...emptyAddress(true),
            addressLine1: s.addressLine,
            city: s.city,
            postalCode: s.postalCode,
            gstin: s.gstin,
            stateCode: stateCode ?? null,
            state: GST_STATES.find(([code]) => code === stateCode)?.[1] ?? "",
          },
        ],
      };
      const choice: LedgerChoice = ledger ? { kind: "ledger", ledger } : s.name || s.phone || s.gstin ? { kind: "party" } : null;
      if (choice) {
        setBillSupplier({ choice, draft });
        setSupplier(choice);
        setNewSupplier(draft);
      }
    }
    // on to the products, where the bill's items are (nothing found: stays here)
    if (queue.length > 0) show("products");
  }

  // the first product in the cart not ready, and what it lacks, by name
  const lineMissing = () => {
    const l = lines.find((x) => {
      const q = Number(x.quantity) || 0;
      return !(parseAmount(x[x.from]) !== null && q >= 1 && placedOf(x) === q && !pastOrder(x));
    });
    if (!l) return ts("missing.lines");
    const product = nameOf(l.productId);
    if (parseAmount(l[l.from]) === null) return t("missing.lineCost", { product });
    if ((Number(l.quantity) || 0) < 1) return t("missing.lineQuantity", { product });
    if (pastOrder(l)) return t("missing.linePast", { product, n: orderLeft(l.productId).toLocaleString("en-IN") });
    return t("missing.lineGodowns", { product });
  };
  // what the card still needs, once Next or Save was tapped
  const missingOf = (s: PurchaseStep) =>
    s === "products"
      ? lines.length === 0
        ? ts("missing.products")
        : locked
          ? ts("countingInCart", {
              product: locked.name,
              godown: locked.spot.name,
              kind: locked.spot.office ? "office" : "godown",
            })
          : lineMissing()
      : s === "amount"
        ? ts("missing.amount")
        : s === "money"
          ? ts("missing.kind")
          : s === "supplier"
            ? supplier?.kind === "ledger"
              ? t("noAddress")
              : t("missing.supplier")
            : s === "paid"
              ? kind === "credit"
                ? t("missing.creditDays")
                : payCap !== null && paid > payCap
                  ? tpf("capOnly", { amount: rupees(payCap) })
                  : !amountOk
                    ? t("missing.paid")
                    : sourceMissing()
              : s === "source"
                ? sourceMissing()
                : s === "bill"
                  ? !billNumberFine(billNumber)
                    ? t("missing.billNumber")
                    : t("missing.billUpload")
                  : s === "details"
                    ? t("missing.date")
                    : "";
  // (Source, beside Payment) what's still to be placed, a wrong UPI ID, or how an account paid its part
  const sourceMissing = () =>
    splitTotal < paid
      ? t("missing.left", { amount: round2(paid - splitTotal).toLocaleString("en-IN") })
      : upiTypedBad
        ? t("missing.upi")
        : t("missing.into");

  // leaving with something entered asks first (not after a save, which goes on to its own page)
  const { dialog: leaveDialog } = useLeaveGuard(
    !saved && !askClosed && (lines.length > 0 || billUrl !== null),
    onDiscard,
  );

  // Save tapped and still working: the button says so and can't be tapped again
  const [saving, setSaving] = useState(false);
  // (what changed meanwhile is asked first)
  const save = () => readThen("save");
  async function sendPurchase() {
    if (closedNow()) return;
    if (!ready) {
      if (openLocked()) return;
      setAt(STEPS[firstOpen]!);
      return guide();
    }
    // someone new with the same name in the same town as one already added: asked first
    // (a phone or short name added there goes into the save and the form; Use them picks the saved one instead)
    const supplierNow =
      supplier?.kind === "party"
        ? await sameName.confirm(newSupplier, null, {
            onUse: (ledger) => setSupplier({ kind: "ledger", ledger }),
          })
        : newSupplier;
    if (!supplierNow) return;
    setNewSupplier(supplierNow);
    // an advance not yet said to be one (the amount changed after Next): asked here too
    if (!(await confirmAdvance())) return;
    setSaving(true);
    setSaveError(null);
    // the products added here that are in the cart: made with the purchase, all of it or nothing
    const { newProducts, makeActive, productOf } = added.savedWith(lines.map((l) => l.productId));
    try {
      const purchase = await savePurchase({
        saveKey,
        dateTime: momentOf(billDay),
        supplierLedgerId: supplier?.kind === "ledger" ? supplier.ledger.id : null,
        // their balance as shown: changed meanwhile, the purchase is refused and told
        supplierBalanceSeen: picked?.party && picked.balance ? balanceSeen(picked.balance) : null,
        purchaseOrderId: order?.id ?? null,
        stockCountLineId: countLine,
        newSupplier: supplier?.kind === "party" ? partyInput(supplierNow) : null,
        supplierInvoiceNumber: billNumber,
        newProducts,
        makeActive,
        lines: lines.map((l, i) => ({
          ...productOf(l.productId),
          quantity: Number(l.quantity),
          rateBeforeGst: figures[i]!.rate / 100,
          godowns: Object.entries(l.godowns)
            .filter(([, v]) => (Number(v) || 0) > 0)
            .map(([godownId, v]) => ({
              godownId,
              quantity: Number(v),
              beforeCount: isEarly(l.productId, godownId),
            })),
        })),
        freightCharges: paise(freight) / 100,
        packingCharges: paise(packing) / 100,
        loadingCharges: paise(loadingCharges) / 100,
        otherCharges: paise(otherCharges) / 100,
        discount: offPaise / 100,
        kind: kind!,
        ...(kind === "cash"
          ? {
              cashAmount: places[0]!.amount,
              advanceSetOff: setOff > 0,
              bankParts: placesUsed
                .filter((p) => p.id !== "cash")
                .map((p) => ({
                  bankDetailsId: p.id,
                  amount: p.amount,
                  mode: bankModes[p.id]!,
                  referenceNumber: (bankRefs[p.id] ?? "").trim() || null,
                })),
              supplierUpiId:
                asksUpi && typedUpiOk && !savedUpis.includes(typedUpi.trim().toLowerCase())
                  ? typedUpi.trim().toLowerCase()
                  : null,
            }
          : { creditPeriodDays: creditDays === "" ? null : Number(creditDays) }),
        vehicleNumber: vehicle || null,
        remarks: remarks.trim() || null,
        invoiceUrl: billUrl,
      });
      // on to its success page; replace, so going back doesn't land on the filled form
      // a count's purchase: its success card leads back to that count's day
      router.replace(
        `/transaction/purchase/${purchase.transactionId}${countCap ? `?countDay=${countCap.date}` : ""}`,
      );
    } catch (err) {
      setSaving(false);
      // their balance changed meanwhile: the new one taken, and told
      const now = balanceNowOf(err);
      if (now !== null && picked) {
        setBalanceMoved({ was: picked.balance ? balanceSeen(picked.balance) : 0, now });
        setSupplier({ kind: "ledger", ledger: { ...picked, balance: asBalanceParts(now) } });
        return;
      }
      const e = err as { data?: { code?: string }; message?: string };
      const code = e?.data?.code;
      setSaveError(
        code === undefined
          ? ts("errors.network")
          : code === "TOO_MANY_REQUESTS"
            ? ts("errors.busy")
            : // the server's own words where they say what to fix (more than cash holds, a godown being counted ...)
              (code === "BAD_REQUEST" || code === "CONFLICT" || code === "PRECONDITION_FAILED") &&
                e.message
              ? e.message
              : code === "NOT_FOUND"
                ? t("errors.gone")
                : t("errors.failed"),
      );
    }
  }

  return {
    t,
    ts,
    tc,
    tpf,
    locale,
    isAdmin,
    cashNew,
    setCashSearch,
    loading,
    loadFailed,
    retryLoad,
    products,
    addNew: added.addNew,
    bringBack: added.bringBack,
    isNew: added.isNew,
    categories: categories ?? [],
    packOf,
    nameOf,
    buyable,
    order,
    orderLine,
    orderLeft,
    openLineOf,
    // the order completed or cancelled, once said
    askClosed: askClosed ? orderClosed : null,
    editingOrder,
    openOrderEdit,
    closeOrderEdit,
    othersOpen,
    showItems,
    browse,
    setBrowse,
    orderBrowse,
    setOrderBrowse,
    choosing,
    setChoosing,
    openChoices,
    putChoices,
    openItem,
    orderCost,
    orderLocked,
    spotsOf,
    heldNow,
    lines,
    figures,
    putLine,
    removeLine,
    kept,
    countCap,
    cardFor,
    isEarly,
    markEarly,
    askFor,
    setAskFor,
    setCardFor,
    itemsTotal,
    discount,
    setDiscount: typeDiscount,
    freight,
    setFreight,
    packing,
    setPacking,
    loadingCharges,
    setLoadingCharges,
    otherCharges,
    setOtherCharges,
    grossTotal: grossPaise / 100,
    total,
    askingFree,
    askFreeFor,
    setChainFree,
    weightedCostGst,
    kind,
    pickKind,
    supplier,
    setSupplier,
    newSupplier,
    setNewSupplier,
    editingSupplier,
    setEditingSupplier,
    matched,
    accountBefore,
    dueNow,
    advance,
    askingAdvance,
    setOff,
    paid,
    paidText,
    typePaid: setPaidText,
    places,
    splitTotal,
    payCap,
    putSource,
    clearSource,
    bankRefs,
    supplierName,
    upiKept,
    qrItems,
    upiId: {
      typed: typedUpi,
      setTyped: setTypedUpi,
      shapeOk: typedUpiShapeOk,
      ok: typedUpiOk,
      left: upiLeft,
      setLeft: setUpiLeft,
      editing: upiEditing,
      setEditing: setUpiEditing,
      tried,
    },
    creditDays,
    setCreditDays,
    billNumber,
    setBillNumber,
    billDay,
    setBillDay,
    billUrl,
    setBillUrl,
    billBusy,
    setBillBusy,
    billFirst,
    autoFill,
    reading: reader.reading,
    readError,
    billQueue,
    setBillQueue,
    setBillProduct,
    billSeedOf,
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
    next,
    saveError,
    balanceMoved,
    checkPayment,
    saving: saving || creating || waiting?.to === "save",
    // Cart or Next tapped: the products and the order being read again
    checking: waiting !== null && waiting.to !== "save",
    askingChange: asking?.change ?? null,
    answerChange,
    moves,
    closeMoves,
    save,
    today: indiaDay(new Date()),
  };
}

export type PurchaseEntryState = ReturnType<typeof usePurchaseEntryState>;

const PurchaseEntryContext = createContext<PurchaseEntryState | null>(null);
export const PurchaseEntryProvider = PurchaseEntryContext.Provider;

export function usePurchaseEntry() {
  const value = useContext(PurchaseEntryContext);
  if (!value) throw new Error("usePurchaseEntry is used outside PurchaseEntryProvider");
  return value;
}
