"use client";

import type { BankMode, RouterInputs, UpiApp } from "@repo/trpc/client";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { createContext, useContext, useEffect, useState } from "react";

import { bankNameIn } from "~/lib/bank-names";
import { rupees } from "~/lib/format";
import { parseAmount } from "~/lib/price";
import { useLeaveGuard } from "~/lib/use-leave-guard";
import type { SaleForEdit, useSaleEditSources } from "~/providers/sale-edit";
import { useMoneyHeld } from "~/providers/saved";

import { indiaDay } from "../../account/balance";
import {
  draftOk as partyOk,
  draftProblems as partyProblems,
} from "../../account/party/party-fields";
import type { Pack, ProductGroup } from "../../product/products/product-tile";
import type { Pickable } from "../pickers/ledger-picker";
import { asBalanceParts, balanceNowOf, balanceSeen } from "../shared/balance-moved";
import { lineFigures, NAMED_BUYER_FROM, SALE_TDS_RATE } from "../sale/state";
import { refOkFor } from "../shared/bank-mode";
import { buyerPlaces } from "../shared/buyer-places";
import { useNewUpis } from "../shared/new-upis";
import { moveCard, useCardHistory } from "../shared/card-steps";
import { editMovedBy, editorOf, useEditMoved } from "../shared/edit-moved";
import { momentOf } from "../shared/form-basics";
import type { QrItem } from "../shared/qr-spot";
import type { GridPlace } from "../shared/split-grid";
import { buyerText, mergeTyped, movedFields, type SaleTyped, typedOf } from "./typed";

// the stages, in order, as a sale's: the cart (prices only), the customer, always (the sale's own: only their details
// can change; a walk-in: theirs, kept on the sale), the payment (credit: its period; cash: only when the total changed),
// the source (when money moves), then the date. Cash or credit stays as it was saved
export type EditStep = "cart" | "customer" | "payment" | "details";

const round2 = (n: number) => Math.round(n * 100) / 100;

// one item's price with GST, as typed (it starts at the price it sold at); quantity and godowns stay as saved
export type PriceLine = { productId: string; price: string; belowCostOk: boolean };

// what the edit form reads before it opens: the sale as saved, its customer's ledger (none for a walk-in), the
// products (to name and price its items), our bank accounts, and the save
export type SaleEditInput = {
  sale: SaleForEdit;
  ledger: Pickable | null;
  products: ProductGroup[];
  banks: NonNullable<ReturnType<typeof useSaleEditSources>["banks"]>;
  saveEdit: (input: EditSaleIn) => Promise<{ transactionId: string }>;
  saving: boolean;
  saved: boolean;
  onDiscard: () => void;
  // what was typed before it opened again (someone else changed the sale meanwhile); none: as saved
  typed: SaleTyped | null;
  // the sale as it is now, and opening the form again on it
  reload: () => Promise<Reopened | null>;
  onReopen: (now: Reopened, typed: SaleTyped) => void;
};
type Reopened = { sale: SaleForEdit; ledger: Pickable | null };
type EditSaleIn = RouterInputs["transactions"]["sale"]["edit"];

// everything an edit holds and works out. Made once in SaleEditEntry; every stage reads it with useSaleEdit()
export function useSaleEditState({
  sale,
  ledger: ledgerIn,
  products,
  banks,
  saveEdit,
  saving: editSaving,
  saved,
  onDiscard,
  typed,
  reload,
  onReopen,
}: SaleEditInput) {
  const t = useTranslations("transactions.sale");
  const tc = useTranslations("transactions.chat");
  // (the due stage's words are a purchase's)
  const tp = useTranslations("transactions.purchase");
  const locale = useLocale();
  const router = useRouter();

  // each pack size with its product, to find an item's name, photo, saved price and GST %
  const packs = new Map<string, { group: ProductGroup; pack: Pack }>();
  for (const group of products)
    for (const pack of group.packs) packs.set(pack.productId, { group, pack });
  const packOf = (id: string) => packs.get(id) ?? null;
  // the sale's customer's ledger as read when the form opened; its balance replaced when Save finds it changed meanwhile
  const [ledger, setLedger] = useState(ledgerIn);
  // Save refused because their balance changed (another sale or receipt of theirs saved first): it before and now,
  // told in an alert before going back to Payment
  const [balanceMoved, setBalanceMoved] = useState<{ was: number; now: number } | null>(null);
  const savedLine = (id: string) => sale.lines.find((l) => l.productId === id)!;
  // the form as saved, and as it opens: the same, or with what was typed before it opened again
  const [asSaved] = useState(() => typedOf(sale));
  const [opening] = useState(typed ?? asSaved);

  // the answers: each item's price (starting at what it sold at, with GST) and the day
  const linesOf = (f: SaleTyped): PriceLine[] =>
    sale.lines.map((l) => ({
      productId: l.productId,
      price: f.prices[l.productId]!,
      belowCostOk: true,
    }));
  const [lines, setLines] = useState(() => linesOf(opening));
  const putPrice = (line: PriceLine) =>
    setLines((all) => all.map((l) => (l.productId === line.productId ? line : l)));
  // the prices as saved: none changed means nothing about the money changes, so the payment is passed over
  const [startLines] = useState(() => linesOf(asSaved));
  const [day, setDay] = useState(opening.day);
  // the vehicle it went in (as saved, until changed)
  const [vehicle, setVehicle] = useState(opening.vehicle);
  const vehicleChanged = vehicle !== (sale.vehicleNumber ?? "");
  // the product details card over the page: the item whose price is being changed
  const [cardFor, setCardFor] = useState<string | null>(null);

  // the cash discount and the charges, as saved till changed (something come back on it: kept as they are)
  const [discount, setDiscount] = useState(opening.discount);
  const [transport, setTransport] = useState(opening.transport);
  const [packing, setPacking] = useState(opening.packing);
  const [loadingCharges, setLoadingCharges] = useState(opening.loadingCharges);
  const amountsLocked = sale.firstReturnDate !== null;
  const paise = (v: string) => Math.round((parseAmount(v) ?? 0) * 100);

  // the cart, worked out as the server does: each item's figures, the charges and discount as typed, the total
  // rounded to the rupee
  // (a price left as it was keeps the rate it was saved at, to the paisa)
  const figures = lines.map((l, i) => {
    const quantity = savedLine(l.productId).quantity;
    // (the GST % it was sold at)
    const gst = savedLine(l.productId).gstRate;
    if (parseAmount(l.price) !== parseAmount(startLines[i]!.price))
      return lineFigures(parseAmount(l.price) ?? 0, quantity, gst);
    const rate = Math.round(savedLine(l.productId).rateBeforeGst * 100);
    const value = rate * quantity;
    const tax = Math.round((value * gst) / 100);
    return { rate, value, tax, total: value + tax };
  });
  const itemsPaise = figures.reduce((a, f) => a + f.total, 0);
  const itemsTotal = itemsPaise / 100;
  const chargesPaise = paise(transport) + paise(packing) + paise(loadingCharges);
  const grossPaise = itemsPaise + chargesPaise;
  const grossTotal = grossPaise / 100;
  const offPaise = Math.min(paise(discount), grossPaise);
  const figuredPaise = grossPaise - offPaise;
  const total = figuredPaise / 100;
  // a price, the discount or a charge changed from what it opened with
  const pricesChanged =
    lines.some((l, i) => parseAmount(l.price) !== parseAmount(startLines[i]!.price)) ||
    offPaise !== Math.round(sale.discount * 100) ||
    paise(transport) !== Math.round(sale.transportCharges * 100) ||
    paise(packing) !== Math.round(sale.packingCharges * 100) ||
    paise(loadingCharges) !== Math.round(sale.loadingCharges * 100);
  // every price typed (₹0 is given free, asked at Save in its card)
  const pricesOk = lines.every((l) => parseAmount(l.price) !== null);

  // cash or credit, as saved (never changed), and credit's period (as saved, until changed)
  const credit = sale.kind === "credit";
  const [creditDays, setCreditDays] = useState(opening.creditDays);
  const walkIn = !sale.customer;
  // a walk-in's own details (name, phone, email, addresses), as saved till changed: kept on the sale only. As a sale's,
  // the name and phone are needed from ₹50,000 taxable value; on an order, the order's name and phone stay
  const [buyer, setBuyer] = useState(opening.buyer);
  const startBuyer = asSaved.buyer;
  const buyerChanged = walkIn && buyerText(buyer) !== buyerText(startBuyer);
  // a saved customer's details changed here: kept, and saved only with the edit
  const [customerEdit, setCustomerEdit] = useState(opening.customerEdit);
  const chargeRate = Math.max(0, ...sale.lines.map((l) => l.gstRate));
  const taxablePaise =
    figures.reduce((a, f) => a + f.value, 0) +
    Math.round((chargesPaise * 100) / (100 + chargeRate));
  const buyerNeeded = walkIn && taxablePaise >= NAMED_BUYER_FROM * 100;
  const buyerFixed = {
    name: !!sale.saleOrderId && startBuyer.name !== "",
    phone: !!sale.saleOrderId && startBuyer.phone !== "",
  };

  // what the edit leaves of this bill: the new total less what was paid towards it; more owed (plus) or paid over (minus)
  const editPaid = sale.paid;
  const balance = round2(total - editPaid);
  // the money is asked once the total changed from what was saved
  const asksMoney = pricesChanged && total !== sale.total;
  // what the customer's account has besides this bill (owed +, an advance with us −): the sale's own customer, leaving
  // out what this sale itself still has owed on it
  const balanceOf = (l: Pickable | null) =>
    l?.balance ? (l.balance.today.side === "debit" ? 1 : -1) * l.balance.today.amount : 0;
  const besides = ledger?.party ? round2(balanceOf(ledger) - (sale.total - editPaid)) : 0;
  const heldAdvance = Math.max(0, -besides);
  // the Payment stage's rows, as an edited purchase's: their account before this bill (an advance, or else the old
  // due), the edited bill, Received originally, then the total: still owed (+, Total due) or paid over (−, Total advance)
  // (credit: no originally row, so what was since settled on the bill is in their account's row, and the rows still add
  // up to the total)
  const shownBefore = credit ? round2(besides - editPaid) : besides;
  const accountBefore = {
    kind: shownBefore < 0 ? ("advance" as const) : ("due" as const),
    amount: Math.abs(shownBefore),
    unknown: !!sale.customer && !ledger?.balance,
  };
  const totalLeft = round2(besides + balance);
  const dueNow = Math.max(0, totalLeft);
  // a customer's cash: an advance of theirs is taken off the bill, as much as it takes. A walk-in has no account: all
  // that's left is received now, or all that's paid over is paid back
  const taking = asksMoney && !credit && !walkIn;
  const refunding = asksMoney && !credit && walkIn && balance < 0;
  const setOff = taking ? Math.min(heldAdvance, Math.max(0, balance)) : 0;
  const [receivedText, setReceivedText] = useState("");
  const [tdsOnIt, setTdsOnIt] = useState(false);
  const tdsIs = taking && tdsOnIt;
  // Want to receive: typed, what's to be settled; the TDS they deducted comes off it, and the rest is To receive. It
  // goes to the older dues first, then this bill; past both, an advance with us. Needed while there's a Total due
  const receiveNeeded = taking && totalLeft > 0;
  const wanted = taking ? (parseAmount(receivedText) ?? 0) : 0;
  const received =
    credit || !asksMoney
      ? 0
      : walkIn
        ? Math.abs(balance)
        : tdsIs
          ? round2(wanted * (1 - SALE_TDS_RATE / 100))
          : wanted;
  const tdsAmount = tdsIs ? round2(wanted - received) : 0;
  const movingLabel = refunding ? tp("toPayAmount") : t("toReceiveOnly");
  // (their balance not known: never asked about a wrong advance)
  const advance = taking && ledger?.balance && wanted > dueNow ? round2(wanted - dueNow) : 0;
  // an advance in it: asked once before going on, as a sale's; asked again if the advance changes
  const [advanceOk, setAdvanceOk] = useState<number | null>(null);
  const [askingAdvance, setAskingAdvance] = useState<((go: boolean) => void) | null>(null);
  function confirmAdvance() {
    if (advance <= 0 || advanceOk === advance) return Promise.resolve(true);
    return new Promise<boolean>((answer) =>
      setAskingAdvance(() => (go: boolean) => {
        setAskingAdvance(null);
        if (go) setAdvanceOk(advance);
        answer(go);
      }),
    );
  }

  // cash: a card each for cash and every bank account, what came in (or went out) typed
  const [gridTexts, setGridTexts] = useState<Record<string, string>>({});
  const [gridModes, setGridModes] = useState<Record<string, BankMode | null>>({});
  const [refs, setRefs] = useState<Record<string, { mode: BankMode; text: string }>>({});
  // paid back to a walk-in: what cash and each account hold (its Balance in the + Source popup, and the cap)
  const { money } = useMoneyHeld({ enabled: refunding });
  const gridPlaces: GridPlace[] = ["cash", ...banks.map((b) => b.id)].map((id) => {
    const b = banks.find((x) => x.id === id);
    return {
      id,
      name: id === "cash" ? tc("cash") : b ? bankNameIn(b.bankName, locale) : "",
      sub: id === "cash" ? null : `••${b?.last4 ?? ""}`,
      held: !refunding ? null : id === "cash" ? (money?.cash ?? null) : (money?.banks.find((x) => x.id === id)?.available ?? null),
      text: gridTexts[id] ?? "",
      amount: Number(gridTexts[id]) || 0,
      mode: id === "cash" ? null : (gridModes[id] ?? null),
    };
  });
  const gridTotal = round2(gridPlaces.reduce((sum, p) => sum + p.amount, 0));
  const gridAccs = gridPlaces.filter((p) => p.id !== "cash" && p.amount > 0);
  const refOf = (id: string, mode: BankMode | null) =>
    mode && refs[id]?.mode === mode ? refs[id]!.text : "";
  // UPI IDs typed for our accounts that had none (an edit is the admin's); an account's UPI IDs, saved or typed
  const { upiIdsOf, putNewUpi, clearNewUpis, bankUpiIdsFor, newUpiApi } = useNewUpis(banks, true);
  // a source put in (or changed), and one taken out
  function putSource(
    id: string,
    part: { amount: number; mode: BankMode | null; ref: string; newUpi?: { upiId: string; provider: UpiApp } | null },
  ) {
    putNewUpi(id, part.mode, part.newUpi);
    setGridTexts((all) => ({ ...all, [id]: part.amount > 0 ? String(part.amount) : "" }));
    setGridModes((all) => ({ ...all, [id]: part.mode }));
    setRefs((all) => {
      const rest = { ...all };
      delete rest[id];
      return part.mode ? { ...rest, [id]: { mode: part.mode, text: part.ref } } : rest;
    });
  }
  function clearSource(id: string) {
    putSource(id, { amount: 0, mode: null, ref: "" });
  }
  // the sources add up to what's received; every account says how, with a reference that fits, and UPI has a UPI ID
  const intoOk =
    received > 0 &&
    gridTotal === received &&
    gridAccs.every(
      (p) =>
        p.mode !== null &&
        refOkFor(p.mode, refOf(p.id, p.mode)),
    );
  // the total (a price) changed: what's received starts again; what's received changed: where it came
  // in starts again
  useEffect(() => {
    setReceivedText("");
    setTdsOnIt(false);
    setAdvanceOk(null);
  }, [total]);
  useEffect(() => {
    setGridTexts({});
    setGridModes({});
    clearNewUpis();
    setRefs({});
  }, [received, clearNewUpis]);
  // a QR for each account by UPI with a UPI ID of ours, inside its card
  const qrItems: QrItem[] = gridAccs
    .filter((p) => !refunding && p.mode === "upi" && upiIdsOf(p.id).length > 0)
    .map((p) => ({
      key: p.id,
      title: `${p.name} ${p.sub ?? ""}`.trim(),
      upiIds: upiIdsOf(p.id),
      payee: banks.find((b) => b.id === p.id)?.accountHolderName ?? "",
      amount: p.amount,
    }));

  // when each stage is filled in; Next or Save tapped with something missing shows it in red
  const [tried, setTried] = useState(false);
  const amountOk = !receiveNeeded || received > 0 || setOff > 0;
  const complete: Record<EditStep, boolean> = {
    cart: pricesOk,
    customer: !walkIn || partyOk(buyer, true, !buyerNeeded, !buyerNeeded),
    // credit: its period never more than 365 days; cash: some money received, or an advance taken off, while there's
    // a Total due, and (Source beside it) where it came in, the whole of it
    payment: credit ? creditDays === "" || Number(creditDays) <= 365 : amountOk && (received === 0 || intoOk),
    details: day !== "",
  };
  // what a walk-in's details still need
  function buyerMissing() {
    const bad = partyProblems(buyer, true, !buyerNeeded, !buyerNeeded);
    if (bad.party.name || (bad.party.phone && buyer.phone === "")) return t("missing.buyer");
    return bad.addresses.some((a) => a && "same" in a && a.same)
      ? t("sameAddress")
      : bad.addresses.some((a) => a && Object.values(a).some(Boolean))
        ? t("missing.address")
        : null;
  }
  const missingOf = (s: EditStep) =>
    s === "cart"
      ? t("missing.amount")
      : s === "details"
        ? t("missing.date")
        : s === "customer"
          ? buyerMissing()
          : credit
            ? tp("missing.creditDays")
            : !amountOk
              ? t("missing.received")
              : // (Source, beside it) what's still to be placed, or (all placed) how an account got its part
                gridTotal < received
                ? t("missing.left", { amount: rupees(round2(received - gridTotal)) })
                : t("missing.into");

  // moving between stages: the phone's Back goes to the stage before
  const STEPS: EditStep[] = [
    "cart",
    "customer",
    // (where it came in, or is paid back from, sits beside Payment)
    ...(credit || asksMoney ? (["payment"] as const) : []),
    "details",
  ];
  const [at, setAt] = useState<EditStep>("cart");
  const current = STEPS.includes(at) ? at : "cart";
  const index = STEPS.indexOf(current);
  const firstOpen = STEPS.findIndex((s) => !complete[s]);
  const ready = firstOpen === -1;
  // (a stage skipped can't be opened from the summary)
  const reachable = (s: EditStep) =>
    STEPS.includes(s) && STEPS.indexOf(s) <= (ready ? STEPS.length - 1 : firstOpen);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const remember = useCardHistory<EditStep>("cart", (card) => {
    moveCard(() => {
      setTried(false);
      setAt(card);
    }, true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
  function show(step: EditStep) {
    moveCard(
      () => {
        setTried(false);
        setAt(step);
      },
      STEPS.indexOf(step) < index,
    );
    remember(step);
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
  // a ₹0 bill from the discount (free items were asked about at their Save): asked at Cart's Next whether it all goes free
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
  async function next() {
    if (!complete[current]) return guide();
    if (current === "cart" && pricesChanged && !(await confirmFree())) return;
    if (current === "payment" && !(await confirmAdvance())) return;
    // the cart as it was: past the payment (a credit sale's Due), to the details (Back comes the same way)
    if (current === "customer" && !pricesChanged) return show("details");
    show(STEPS[index + 1]!);
  }
  // Back: the stage before
  function back() {
    show(current === "details" && !pricesChanged ? "customer" : STEPS[index - 1]!);
  }

  // the credit period changed from what was saved
  const daysChanged =
    credit && (creditDays === "" ? null : Number(creditDays)) !== sale.creditPeriodDays;
  // leaving with a change made asks first (not after the save, which goes on to its success card)
  const changed =
    day !== indiaDay(new Date(sale.dateTime)) ||
    total !== sale.total ||
    pricesChanged ||
    daysChanged ||
    vehicleChanged ||
    buyerChanged ||
    customerEdit !== null;
  const { dialog: leaveDialog } = useLeaveGuard(!saved && changed, onDiscard);

  // the save: everything as saved, with the new prices, the day, and what moves now (cash only)
  const [saveKey] = useState(() => crypto.randomUUID());
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // the server's own words only where they say what to fix; anything else a plain message
  function saveErrorOf(err: unknown) {
    const e = err as { data?: { code?: string }; message?: string };
    const code = e?.data?.code;
    return code === undefined
      ? t("errors.network")
      : code === "TOO_MANY_REQUESTS"
        ? t("errors.busy")
        : (code === "BAD_REQUEST" || code === "CONFLICT" || code === "PRECONDITION_FAILED") &&
            e.message
          ? e.message
          : code === "NOT_FOUND"
            ? t("errors.gone")
            : t("errors.failed");
  }
  // refused because someone else changed the sale meanwhile: which changes stay is asked, then the form opens again on
  // the sale as it is now with them, to be checked and saved
  const editMoved = useEditMoved();
  const th = useTranslations("history.timeline.fields");
  async function askMoved() {
    const now = await reload();
    if (!now) return setSaveError(t("errors.network"));
    const yours: SaleTyped = {
      prices: Object.fromEntries(lines.map((l) => [l.productId, l.price])),
      discount,
      transport,
      packing,
      loadingCharges,
      creditDays,
      day,
      vehicle,
      buyer,
      customerEdit,
    };
    editMoved.ask({
      kind: "sale",
      who: editorOf(sale.lastEdit, now.sale.lastEdit),
      fields: movedFields(sale, now.sale, yours, {
        packOf,
        price: t("priceGst"),
        label: (f) => th(f as "date"),
        days: (v) => (v === "" ? th("noPeriod") : th("days", { n: Number(v) })),
        locale,
      }),
      done: (side) => onReopen(now, mergeTyped(now.sale, yours, side)),
    });
  }
  async function save() {
    // nothing changed: nothing saved, no edit recorded; straight back to the sale
    if (!changed) {
      router.replace(`/history/${sale.transactionId}`);
      return;
    }
    if (!ready) {
      setAt(STEPS[firstOpen]!);
      return guide();
    }
    if (!(await confirmAdvance())) return;
    setSaving(true);
    setSaveError(null);
    const moving = received > 0;
    const input: EditSaleIn = {
      transactionId: sale.transactionId,
      saveKey,
      seen: sale.seen,
      dateTime: momentOf(day),
      remarks: sale.remarks,
      vehicleNumber: vehicle.trim() || null,
      discount: offPaise / 100,
      transportCharges: paise(transport) / 100,
      packingCharges: paise(packing) / 100,
      loadingCharges: paise(loadingCharges) / 100,
      lines: lines.map((l, i) => {
        const s = savedLine(l.productId);
        return {
          productId: l.productId,
          quantity: s.quantity,
          rateBeforeGst: figures[i]!.rate / 100,
          belowCostOk: l.belowCostOk,
          godowns: s.godowns,
        };
      }),
      kind: sale.kind,
      creditPeriodDays: credit && creditDays !== "" ? Number(creditDays) : null,
      cashAmount: moving && !credit ? gridPlaces[0]!.amount : 0,
      bankParts:
        moving && !credit
          ? gridAccs.map((p) => ({
              bankDetailsId: p.id,
              amount: p.amount,
              mode: p.mode!,
              referenceNumber: refOf(p.id, p.mode).trim() || null,
            }))
          : [],
      // (money paid back goes to their UPI ID: none of ours added)
      bankUpiIds:
        moving && !credit && !refunding
          ? bankUpiIdsFor(gridAccs.map((p) => ({ bankDetailsId: p.id, mode: p.mode, amount: p.amount })))
          : [],
      tdsDeducted: tdsIs && received > 0,
      settleAmount: tdsIs && received > 0 ? wanted : null,
      advanceSetOff: setOff > 0,
      // the sale's customer's balance as shown: changed meanwhile, the edit is refused and told
      customerBalanceSeen: ledger?.party && ledger.balance ? balanceSeen(ledger.balance) : null,
      // a saved customer's details, or a walk-in's on the sale, as changed here (unchanged: as saved)
      customerEdit: customerEdit?.input ?? null,
      ...(buyerChanged
        ? {
            buyer: { name: buyer.name.trim(), phone: buyer.phone, email: buyer.email.trim() },
            ...buyerPlaces(buyer.addresses),
          }
        : {}),
    };
    try {
      const done = await saveEdit(input);
      // on to its success card; replace, so going back doesn't land on the form
      router.replace(`/history/${done.transactionId}/edit/done`);
    } catch (err) {
      if (editMovedBy(err)) {
        await askMoved();
        return setSaving(false);
      }
      setSaving(false);
      // their balance changed meanwhile: the new one taken, and told
      const now = balanceNowOf(err);
      if (now !== null && ledger) {
        setBalanceMoved({ was: ledger.balance ? balanceSeen(ledger.balance) : 0, now });
        setLedger({ ...ledger, balance: asBalanceParts(now) });
        return;
      }
      setSaveError(saveErrorOf(err));
    }
  }
  // the alert's one answer: back to Payment, to check it with the new balance
  function checkPayment() {
    setBalanceMoved(null);
    if (STEPS.includes("payment")) show("payment");
  }

  return {
    discount,
    setDiscount,
    transport,
    setTransport,
    packing,
    setPacking,
    loadingCharges,
    setLoadingCharges,
    grossTotal,
    amountsLocked,
    t,
    tc,
    locale,
    sale,
    packOf,
    savedLine,
    lines,
    figures,
    putPrice,
    cardFor,
    setCardFor,
    itemsTotal,
    total,
    askingFree,
    credit,
    creditDays,
    setCreditDays,
    walkIn,
    buyer,
    setBuyer,
    buyerNeeded,
    buyerFixed,
    setTried,
    tp,
    banks,
    editPaid,
    accountBefore,
    totalLeft,
    dueNow,
    refunding,
    receiveNeeded,
    received,
    receivedText,
    wanted,
    movingLabel,
    tdsOnIt: tdsIs,
    flipTds: setTdsOnIt,
    tdsAmount,
    setOff,
    advance,
    askingAdvance,
    typeReceived: setReceivedText,
    gridPlaces,
    putSource,
    clearSource,
    refOf,
    gridTotal,
    upiIdsOf,
    newUpiApi,
    qrItems,
    day,
    vehicle,
    setVehicle,
    setDay,
    tried,
    complete,
    steps: STEPS,
    current,
    index,
    reachable,
    summaryOpen,
    setSummaryOpen,
    missingOf,
    show,
    next,
    back,
    leaveDialog,
    save,
    saving: saving || editSaving,
    saveError,
    balanceMoved,
    checkPayment,
    editMovedDialog: editMoved.dialog,
    customerEdit,
    setCustomerEdit,
  };
}

export type SaleEditState = ReturnType<typeof useSaleEditState>;

const SaleEditContext = createContext<SaleEditState | null>(null);
export const SaleEditProvider = SaleEditContext.Provider;

export function useSaleEdit() {
  const value = useContext(SaleEditContext);
  if (!value) throw new Error("useSaleEdit is used outside SaleEditProvider");
  return value;
}
