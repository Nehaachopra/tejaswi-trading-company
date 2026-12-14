"use client";

import { appOfUpi, type BankMode, upiFormatOk } from "@repo/trpc/client";
import { useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";

import { bankNameIn } from "~/lib/bank-names";
import { packLabel, rupees } from "~/lib/format";
import { parseAmount, unitsIn } from "~/lib/price";
import { useLeaveGuard } from "~/lib/use-leave-guard";
import { usePurchaseData } from "~/providers/purchase";
import { useCountLine } from "~/providers/stock-count";

import { indiaDay } from "../../account/balance";
import { draftInput as partyInput, draftOk as partyOk, emptyDraft as emptyParty, type PartyDraft } from "../../account/party/party-fields";
import { useSameNameConfirm } from "../../account/party/same-name";
import type { Pack, ProductGroup } from "../../product/products/product-tile";
import { productTitle } from "../../product/products/product-tile";
import type { LedgerChoice } from "../pickers/ledger-picker";
import { usePhoneMatches } from "../pickers/party-finder";
import { emptyLine, lineFigures, type OrderLine } from "../order/new/state";
import { refOkFor } from "../shared/bank-mode";
import type { Browse } from "../shared/product-lists/browse-products";
import type { OrderBrowse } from "../shared/product-lists/order-items";
import { type QrItem } from "../shared/qr-spot";
import { moveCard, useCardHistory } from "../shared/card-steps";
import { momentOf } from "../shared/form-basics";
import { earlyKey, firstLocked, lockedPart } from "../shared/locked-godowns";

// the cards, in order: the cart, the amount (charges, a cash discount), cash or credit, who it's from, what's paid now
// (cash) or the credit period (credit), where it's paid from (cash, when something is), the supplier's bill, then the vehicle, remarks and Save
export type PurchaseStep = "products" | "amount" | "money" | "supplier" | "paid" | "source" | "bill" | "details";
const ALL_STEPS: PurchaseStep[] = ["products", "amount", "money", "supplier", "paid", "source", "bill", "details"];

const round2 = (n: number) => Math.round(n * 100) / 100;

// the supplier's own bill number: up to 16 letters, digits, / and -, as GST allows (as the server checks it)
export const BILL_NUMBER_MAX = 16;
export const billNumberOk = (v: string) => /^[A-Z0-9/-]{1,16}$/.test(v);

// one pack size in the cart, as a purchase order's line: the cost per unit with GST, the cost before GST and with GST
// (each fills the others; `from` is the one typed last), how many, and how many go into each godown
export type CartLine = OrderLine & { godowns: Record<string, string> };

// a godown and how many of a pack size it holds now, and whether it's being counted (locked)
export type GodownSpot = { godownId: string; name: string; held: number; counting: boolean; countingBy?: string | null; office?: boolean };

// the godowns' parts of a line, as numbers
export const placedOf = (line: Pick<CartLine, "godowns">) => Object.values(line.godowns).reduce((a, v) => a + (Number(v) || 0), 0);

// an order's item of any brand being shared out among its brands: the brands added so far, the one whose card is
// open, and whether it was in the cart already. Nothing of it is in the cart until Add to cart
export type Choosing = { lineId: string; lines: CartLine[]; brandFor: string | null; saved: boolean };

// everything the purchase form holds and works out. Made once in PurchaseEntry; every card reads it with
// usePurchaseEntry()
export function usePurchaseEntryState({ isAdmin, onDiscard }: { isAdmin: boolean; onDiscard: () => void }) {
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
  const sameName = useSameNameConfirm();
  const { products, categories, godowns, stock, sources, order: liveOrder, orderClosed, refreshItems, orderLedger, loading, loadFailed, retryLoad, savePurchase, saving: creating, saved } = usePurchaseData();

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
  const [billDay, setBillDay] = useState("");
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

  // each pack size with its product, to find a line's name, photo and GST %
  const packs = new Map<string, { group: ProductGroup; pack: Pack }>();
  for (const group of products ?? []) for (const pack of group.packs) packs.set(pack.productId, { group, pack });
  const packOf = (id: string) => packs.get(id) ?? null;
  const nameOf = (id: string) => {
    const p = packOf(id);
    return p ? `${productTitle(p.group)} ${packLabel(p.pack.packSize, p.pack.packSizeCode, p.pack.packCount)}` : "";
  };
  // a pack size can be bought once it has a GST %
  const buyable = (p: Pack) => p.gstPercent != null;
  // an arrival on a purchase order: the order's line for a pack size, its own, or an open row (no brand) of its
  // sub-category and pack size, which any brand fills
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
  // the order's any-brand item a product goes on, while the order still waits for some of it (one the order has by name: its own)
  const openLineOf = (productId: string) => {
    const l = orderLine(productId);
    return l && l.productId === null && l.quantity > l.received ? l : null;
  };
  // an any-brand item's popup: opened from its card, or from one of its brands in the cart with all of them in it
  const [choosing, setChoosing] = useState<Choosing | null>(null);
  // the cart as it would be: while that popup is open, with the brands added there for it
  const cartNow = choosing ? [...lines.filter((l) => openLineOf(l.productId)?.id !== choosing.lineId), ...choosing.lines] : lines;
  // how many of a pack size the order still waits for (never more can come on it), and what one pack was ordered at
  // (with GST, before the order's discount, which goes in the Discount box instead; none agreed: nothing filled in)
  const orderLeft = (productId: string) => {
    const l = orderLine(productId);
    if (!l) return 0;
    // (an item of no brand may come as two brands: what the cart takes of the other one counts too)
    const others = cartNow.reduce((a, c) => (c.productId !== productId && orderLine(c.productId)?.id === l.id ? a + (Number(c.quantity) || 0) : a), 0);
    return Math.max(0, l.quantity - l.received - others);
  };
  // more of an ordered pack size in the cart than the order still waits for (the order changed, or more came, meanwhile)
  const pastOrder = (l: CartLine) => orderLine(l.productId) !== null && (Number(l.quantity) || 0) > orderLeft(l.productId);
  const orderCost = (productId: string) => {
    const l = orderLine(productId);
    return l && l.total !== null && l.quantity > 0 ? String(round2((l.total + l.orderDiscountShare) / l.quantity)) : "";
  };
  // every active godown, with how many of a pack size it holds now
  const spotsOf = (productId: string): GodownSpot[] =>
    (godowns ?? []).map((g) => {
      const held = stock?.find((s) => s.godownId === g.id)?.products.flatMap((p) => p.packs).find((p) => p.productId === productId)?.quantity ?? 0;
      return { godownId: g.id, name: g.godownName, held, counting: g.beingCounted, countingBy: g.countingBy, office: g.type === "office" };
    });

  // how many of each pack size there are now, in every godown together
  const held = useMemo(() => {
    const all = new Map<string, number>();
    for (const g of stock ?? []) for (const p of g.products) for (const k of p.packs) all.set(k.productId, (all.get(k.productId) ?? 0) + k.quantity);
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
  const chargesPaise = paise(freight) + paise(packing) + paise(loadingCharges) + paise(otherCharges);
  // the bill before the cash discount, the discount (never more than the bill), then the total rounded to the rupee
  // (the difference is Round off)
  const grossPaise = itemsPaise + chargesPaise;
  const offPaise = Math.min(paise(discount), grossPaise);
  const figuredPaise = grossPaise - offPaise;
  const totalPaise = Math.round(figuredPaise / 100) * 100;
  const roundOff = (totalPaise - figuredPaise) / 100;
  const total = totalPaise / 100;

  // an arrival on a purchase order: the order's discount for what's arriving now (each item's share, by the part of it
  // that comes) fills the Discount box, again whenever the cart changes, until a discount is typed: then it's left as
  // typed
  const [discountTyped, setDiscountTyped] = useState(false);
  const typeDiscount = (v: string) => {
    setDiscountTyped(true);
    setDiscount(v);
  };
  const orderOffPaise = order
    ? lines.reduce((a, l) => {
        const o = orderLine(l.productId);
        return o && o.quantity > 0 ? a + Math.round((o.orderDiscountShare * 100 * (Number(l.quantity) || 0)) / o.quantity) : a;
      }, 0)
    : 0;
  useEffect(() => {
    if (order && !discountTyped) setDiscount(orderOffPaise > 0 ? String(orderOffPaise / 100) : "");
  }, [order, orderOffPaise, discountTyped]);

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
  const putLine = (line: CartLine) =>
    setLines((all) => (all.some((l) => l.productId === line.productId) ? all.map((l) => (l.productId === line.productId ? line : l)) : [...all, line]));
  // (the counted item stays in the cart: its cost and quantity can still change)
  const kept = (productId: string) => countCap?.productId === productId;
  const removeLine = (productId: string) => setLines((all) => all.filter((l) => l.productId !== productId || kept(productId)));
  // an any-brand item's brands go in the cart, each in its place (none: all of them come out)
  const putChoices = (lineId: string, chosen: CartLine[]) =>
    setLines((all) => [
      ...all.flatMap((l) => (openLineOf(l.productId)?.id === lineId ? chosen.filter((c) => c.productId === l.productId) : [l])),
      ...chosen.filter((c) => !all.some((l) => l.productId === c.productId)),
    ]);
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
  const [browse, setBrowse] = useState<Browse>({ categoryId: null, subCategoryId: null, brand: null });
  const [orderBrowse, setOrderBrowse] = useState<OrderBrowse>({ category: null, sub: null, brand: null });
  const [othersOpen, setOthersOpen] = useState(false);
  // packs said to have been unloaded into a godown before its count began (pack size | godown), and the card that
  // opens asking it
  const [early, setEarly] = useState<Set<string>>(() => new Set());
  const markEarly = (productId: string, godownId: string) => setEarly((was) => new Set(was).add(earlyKey(productId, godownId)));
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
  const payCap = places.every((p) => p.held !== null) ? round2(places.reduce((sum, p) => sum + Math.max(0, p.held!), 0)) : null;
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
  const savedUpis = (picked ? (picked.party?.upiIds ?? []) : newSupplier.upiIds.map((u) => u.upiId.trim())).map((u) => u.toLowerCase()).filter((u) => upiFormatOk(u));
  const [typedUpi, setTypedUpi] = useState("");
  const [upiLeft, setUpiLeft] = useState(false);
  const [upiEditing, setUpiEditing] = useState(false);
  const typedUpiShapeOk = upiFormatOk(typedUpi.trim());
  // one saved on them is taken as it is; a typed one must have a handle a UPI app gives out
  const typedUpiOk = typedUpiShapeOk && (appOfUpi(typedUpi) !== null || savedUpis.includes(typedUpi.trim().toLowerCase()));
  const asksUpi = kind === "cash" && !!supplier && bankIdsUsed.some((id) => bankModes[id] === "upi");
  // it may be left empty, but one typed must be right (or cleared) before going on: never dropped without a word
  const upiTypedBad = asksUpi && typedUpi.trim() !== "" && !typedUpiOk;
  // kept: saved on them, or typed and Saved; the box then goes, and the ID shows above the QR with its pen
  const upiKept = !upiEditing && typedUpiOk && (upiLeft || savedUpis.includes(typedUpi.trim().toLowerCase()));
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
          .map((p) => ({ key: p.id, title: `${p.name} ${p.sub ?? ""}`.trim(), upiIds: [typedUpi.trim().toLowerCase()], payee: supplierName, amount: p.amount }));
  // an item in the cart with packs placed in a godown being counted now: Next stops and names it (opening it resets it)
  const locked = firstLocked(lines.map((l) => ({ id: l.productId, name: nameOf(l.productId), spot: lockedPart(l.godowns, spotsOf(l.productId), (g) => isEarly(l.productId, g)) })));
  // when each card is filled in
  const linesOk =
    !locked &&
    lines.length > 0 &&
    lines.every((l) => {
      const q = Number(l.quantity) || 0;
      // an ordered pack size: never more than the order still waits for
      return (parseAmount(l[l.from]) ?? 0) > 0 && q >= 1 && placedOf(l) === q && !pastOrder(l);
    });
  const complete: Record<PurchaseStep, boolean> = {
    products: linesOk,
    // (a count's purchase skips the products card: its items are checked here)
    amount: total > 0 && linesOk,
    money: kind !== null,
    supplier:
      (supplier?.kind === "ledger" && !!supplier.ledger.party?.city) ||
      (supplier?.kind === "party" && !matched && partyOk(newSupplier, true)),
    // cash: something paid (or the advance set off), then all of it with a source; credit: a period or none
    paid: kind === "credit" ? creditDays === "" || Number(creditDays) <= 365 : (paid > 0 || setOff > 0) && (payCap === null || paid <= payCap),
    source: kind === "credit" || paid === 0 || (splitOk && !upiTypedBad),
    bill: billNumberOk(billNumber) && billDay !== "" && !billBusy,
    details: true,
  };
  // a count's purchase starts on the cart: no products card. The source only when something's paid now
  const STEPS = ALL_STEPS.filter((s) => !(s === "products" && countLine) && !(s === "source" && (kind !== "cash" || paid === 0)));
  const [at, setAt] = useState<PurchaseStep>(countLine ? "amount" : "products");
  // a count's purchase: the counted item put in once it's known, the whole excess left, all into the counted godown,
  // its card open for the cost; the bill dated the count's day
  const countFilled = useRef(false);
  useEffect(() => {
    if (!countCap || countFilled.current) return;
    countFilled.current = true;
    const q = String(countCap.quantity);
    setLines([{ ...emptyLine(countCap.productId), quantity: q, godowns: { [countCap.godownId]: q } }]);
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
  const remember = useCardHistory<PurchaseStep | "others">(countLine ? "amount" : "products", (card) => {
    moveCard(() => {
      setTried(false);
      setEditingOrder(false);
      // (Add other products is the products stage's second card)
      if (card === "others" || card === "products") setOthersOpen(card === "others");
      setAt(card === "others" ? "products" : card);
    }, true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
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
    if (saved) void refreshItems();
  }
  // something missing: show it in red and put the cursor on its first field
  function guide() {
    setTried(true);
    setTimeout(() => document.querySelector<HTMLElement>('main section [aria-invalid="true"]')?.focus(), 50);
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
  // more of an item in the cart than its order waits for: its popup (or card) opens, to bring it down. True when it did
  function openPast() {
    const past = lines.find(pastOrder);
    if (!past) return false;
    if (!(current === "products" || current === "amount")) setAt("amount");
    setCardFor(past.productId);
    return true;
  }
  async function next() {
    if (closedNow()) return;
    if (!complete[current]) {
      // (the cart's stage stopped by an item in a godown being counted, or past its order: its card opens instead)
      if ((current === "products" || current === "amount") && (openLocked() || openPast())) return;
      return guide();
    }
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

  // cash, the admin's: the supplier stage is only the new supplier's details (no search)
  const cashNew = kind === "cash" && isAdmin && !orderLocked && !cashSearch;

  // what the card still needs, once Next or Save was tapped
  const missingOf = (s: PurchaseStep) =>
    s === "products"
      ? lines.length === 0
        ? ts("missing.products")
        : locked
          ? ts("countingInCart", { product: locked.name, godown: locked.spot.name, kind: locked.spot.office ? "office" : "godown" })
          : ts("missing.lines")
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
                  : t("missing.paid")
              : s === "source"
                ? splitTotal < paid
                  ? t("missing.left", { amount: round2(paid - splitTotal).toLocaleString("en-IN") })
                  : upiTypedBad
                    ? t("missing.upi")
                    : t("missing.into")
              : s === "bill"
                ? !billNumberOk(billNumber)
                  ? t("missing.billNumber")
                  : billDay === ""
                    ? t("missing.billDate")
                    : t("missing.billUpload")
                : "";

  // leaving with something entered asks first (not after a save, which goes on to its own page)
  const { dialog: leaveDialog } = useLeaveGuard(!saved && !askClosed && lines.length > 0, onDiscard);

  // Save tapped and still working: the button says so and can't be tapped again
  const [saving, setSaving] = useState(false);
  async function save() {
    if (closedNow()) return;
    if (!ready) {
      if (openLocked() || openPast()) return;
      setAt(STEPS[firstOpen]!);
      return guide();
    }
    // someone new with the same name in the same town as one already added: asked first
    // (a phone or short name added there goes into the save and the form; Use them picks the saved one instead)
    const supplierNow =
      supplier?.kind === "party" ? await sameName.confirm(newSupplier, null, { onUse: (ledger) => setSupplier({ kind: "ledger", ledger }) }) : newSupplier;
    if (!supplierNow) return;
    setNewSupplier(supplierNow);
    // an advance not yet said to be one (the amount changed after Next): asked here too
    if (!(await confirmAdvance())) return;
    setSaving(true);
    setSaveError(null);
    try {
      const purchase = await savePurchase({
        saveKey,
        dateTime: momentOf(billDay),
        supplierLedgerId: supplier?.kind === "ledger" ? supplier.ledger.id : null,
        purchaseOrderId: order?.id ?? null,
        stockCountLineId: countLine,
        newSupplier: supplier?.kind === "party" ? partyInput(supplierNow) : null,
        supplierInvoiceNumber: billNumber,
        lines: lines.map((l, i) => ({
          productId: l.productId,
          quantity: Number(l.quantity),
          rateBeforeGst: figures[i]!.rate / 100,
          godowns: Object.entries(l.godowns)
            .filter(([, v]) => (Number(v) || 0) > 0)
            .map(([godownId, v]) => ({ godownId, quantity: Number(v), beforeCount: isEarly(l.productId, godownId) })),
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
                .map((p) => ({ bankDetailsId: p.id, amount: p.amount, mode: bankModes[p.id]!, referenceNumber: (bankRefs[p.id] ?? "").trim() || null })),
              supplierUpiId: asksUpi && typedUpiOk && !savedUpis.includes(typedUpi.trim().toLowerCase()) ? typedUpi.trim().toLowerCase() : null,
            }
          : { creditPeriodDays: creditDays === "" ? null : Number(creditDays) }),
        vehicleNumber: vehicle || null,
        remarks: remarks.trim() || null,
        invoiceUrl: billUrl,
      });
      // on to its success page; replace, so going back doesn't land on the filled form
      // a count's purchase: its success card leads back to that count's day
      router.replace(`/transaction/purchase/${purchase.transactionId}${countCap ? `?countDay=${countCap.date}` : ""}`);
    } catch (err) {
      setSaving(false);
      const e = err as { data?: { code?: string }; message?: string };
      const code = e?.data?.code;
      setSaveError(
        code === undefined
          ? ts("errors.network")
          : code === "TOO_MANY_REQUESTS"
            ? ts("errors.busy")
            : // the server's own words where they say what to fix (more than cash holds, a godown being counted ...)
              (code === "BAD_REQUEST" || code === "CONFLICT" || code === "PRECONDITION_FAILED") && e.message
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
    products: products ?? [],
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
    roundOff,
    total,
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
    upiId: { typed: typedUpi, setTyped: setTypedUpi, shapeOk: typedUpiShapeOk, ok: typedUpiOk, left: upiLeft, setLeft: setUpiLeft, editing: upiEditing, setEditing: setUpiEditing, tried },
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
    saving: saving || creating,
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
