"use client";

import { appOfUpi, type BankMode, type RouterInputs, upiFormatOk } from "@repo/trpc/client";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { createContext, useContext, useState } from "react";

import { bankNameIn } from "~/lib/bank-names";
import { rupees } from "~/lib/format";
import { parseAmount, unitsIn } from "~/lib/price";
import { useLeaveGuard } from "~/lib/use-leave-guard";
import type { PurchaseForEdit } from "~/providers/purchase-edit";
import type { useReturnSources } from "~/providers/sale-return";

import { indiaDay } from "../../account/balance";
import type { HeldPartyEdit } from "../../account/party/party-sheet";
import type { Pack, ProductGroup } from "../../product/products/product-tile";
import { billNumberFine } from "../purchase/state";
import { refOkFor } from "../shared/bank-mode";
import { moveCard, useCardHistory } from "../shared/card-steps";
import { editMovedBy, editorOf, useEditMoved } from "../shared/edit-moved";
import { momentOf } from "../shared/form-basics";
import type { QrItem } from "../shared/qr-spot";
import type { GridPlace } from "../shared/split-grid";
import { balanceNowOf } from "../shared/balance-moved";
import {
  type CostLine,
  mergeTyped,
  movedFields,
  type PurchaseTyped,
  rateOf as rateOn,
  typedOf,
} from "./typed";

export type { CostLine };

// the stages, in order, as a purchase's: the cart (prices only), the supplier (only their details can change), the payment
// and its source (only when the total changed), the supplier's bill, then the details. Cash or credit stays as saved
export type EditStep = "cart" | "supplier" | "payment" | "bill" | "details";

const round2 = (n: number) => Math.round(n * 100) / 100;

type EditPurchaseIn = RouterInputs["transactions"]["purchase"]["edit"];

// what the edit form reads before it opens: the purchase as saved, the products (to name and picture its items), cash
// and the bank accounts with what each holds, and the save
export type PurchaseEditInput = {
  purchase: PurchaseForEdit;
  products: ProductGroup[];
  money: ReturnType<typeof useReturnSources>["money"];
  saveEdit: (input: EditPurchaseIn) => Promise<{ transactionId: string }>;
  saving: boolean;
  saved: boolean;
  onDiscard: () => void;
  // what was typed before it opened again (someone else changed the purchase meanwhile); none: as saved
  typed: PurchaseTyped | null;
  // the purchase as it is now, and opening the form again on it
  reload: () => Promise<PurchaseForEdit | null>;
  onReopen: (now: PurchaseForEdit, typed: PurchaseTyped) => void;
};

// everything an edit holds and works out. Made once in the form; every stage reads it with usePurchaseEdit()
export function usePurchaseEditState({
  purchase: p,
  products,
  money,
  saveEdit,
  saving: editSaving,
  saved,
  onDiscard,
  typed,
  reload,
  onReopen,
}: PurchaseEditInput) {
  const t = useTranslations("transactions.purchase");
  const te = useTranslations("transactions.purchase.edit");
  const ts = useTranslations("transactions.sale");
  const tc = useTranslations("transactions.chat");
  const tpf = useTranslations("transactions.payment.form");
  const locale = useLocale();
  const router = useRouter();

  // each pack size with its product, to find an item's photo and pack chip
  const packs = new Map<string, { group: ProductGroup; pack: Pack }>();
  for (const group of products)
    for (const pack of group.packs) packs.set(pack.productId, { group, pack });
  const packOf = (id: string) => packs.get(id) ?? null;
  const savedLine = (id: string) => p.lines.find((l) => l.productId === id)!;
  const sizeOf = (id: string) => {
    const pack = packOf(id)?.pack;
    return pack ? unitsIn(pack) : 1;
  };

  // the answers: each item's cost (starting at its saved rate), the bill, vehicle and remarks
  // (as saved, or with what was typed before it opened again)
  const [opening] = useState(() => typed ?? typedOf(p, packOf));
  const [lines, setLines] = useState<CostLine[]>(opening.lines);
  const putLine = (line: CostLine) =>
    setLines((all) => all.map((l) => (l.productId === line.productId ? line : l)));
  const [cardFor, setCardFor] = useState<string | null>(null);
  // (empty: Bill pending, the number given here once the bill comes)
  const [billNumber, setBillNumber] = useState(opening.billNumber);
  const [billDay, setBillDay] = useState(opening.day);
  const [vehicle, setVehicle] = useState(opening.vehicle);
  // the supplier's bill's file (as attached, until changed), and whether one is uploading
  const [billUrl, setBillUrl] = useState<string | null>(opening.billUrl);
  const [billBusy, setBillBusy] = useState(false);
  // an updated bill in place of the one saved has its own number: the box is emptied and needed; taken off again, the
  // saved number is back
  const billNumberNeeded = p.invoiceUrl !== null && billUrl !== p.invoiceUrl;
  const billNumberRight = billNumberFine(billNumber) && (!billNumberNeeded || billNumber !== "");
  function changeBill(url: string | null) {
    setBillUrl(url ?? p.invoiceUrl);
    if (p.invoiceUrl !== null) setBillNumber(url ? "" : (p.supplierInvoiceNumber ?? ""));
  }
  const [remarks, setRemarks] = useState(opening.remarks);
  // the cash discount and the charges, as saved till changed (a return made on it: kept as they are)
  const [discount, setDiscount] = useState(opening.discount);
  const [freight, setFreight] = useState(opening.freight);
  const [packing, setPacking] = useState(opening.packing);
  const [loadingCharges, setLoadingCharges] = useState(opening.loadingCharges);
  const [otherCharges, setOtherCharges] = useState(opening.otherCharges);
  const amountsLocked = p.firstReturnDate !== null;
  const paise = (v: string) => Math.round((parseAmount(v) ?? 0) * 100);

  // each item's rate before GST, in paise (a cost left as it was keeps the saved one)
  const rateOf = (l: CostLine) => rateOn(p, l);
  // the cart, worked out as the server does: each item's value (its saved discount off) and GST, the charges and cash
  // discount as typed, the total rounded to the rupee
  const figures = lines.map((l) => {
    const s = savedLine(l.productId);
    const rate = rateOf(l);
    const value = Math.max(0, rate * s.quantity - Math.round(s.discount * 100));
    const tax = Math.round((value * s.gstRate) / 100);
    return { rate, value, tax, total: value + tax };
  });
  const itemsPaise = figures.reduce((a, f) => a + f.total, 0);
  const chargesPaise =
    paise(freight) + paise(packing) + paise(loadingCharges) + paise(otherCharges);
  // (the discount never more than the bill before it)
  const grossTotal = (itemsPaise + chargesPaise) / 100;
  const discountPaise = Math.min(paise(discount), itemsPaise + chargesPaise);
  const figuredPaise = itemsPaise + chargesPaise - discountPaise;
  const total = figuredPaise / 100;
  const itemsTotal = itemsPaise / 100;
  // every cost typed (₹0 is got free, asked at its Save)
  const costsOk = lines.every((l) => parseAmount(l[l.from]) !== null);
  const pricesChanged =
    lines.some((l) => rateOf(l) !== Math.round(savedLine(l.productId).rateBeforeGst * 100)) ||
    discountPaise !== Math.round(p.discount * 100) ||
    paise(freight) !== Math.round(p.freightCharges * 100) ||
    paise(packing) !== Math.round(p.packingCharges * 100) ||
    paise(loadingCharges) !== Math.round(p.loadingCharges * 100) ||
    paise(otherCharges) !== Math.round(p.otherCharges * 100);

  // the money, asked whenever the total changed, by cash or credit as saved. The bill up, cash: any amount paid now, as a purchase's
  // payment (older dues first; past all that's due an advance), an advance with them set off unless switched off;
  // credit owes it. Cash: decided by the total (their account, the edited bill, less what was paid originally), not by
  // the bill going up or down
  const paid = p.paid;
  const rise = round2(total - p.total);
  const asksMoney = pricesChanged && rise !== 0;
  // the supplier's account as read when the form opened (what we owe them +, an advance with them −); replaced when
  // Save finds it changed meanwhile
  const [supplierBalance, setSupplierBalance] = useState(p.supplierBalance);
  // Save refused because their balance changed (another purchase or payment of theirs saved first): it before and now,
  // told in an alert before going back to Payment
  const [balanceMoved, setBalanceMoved] = useState<{ was: number; now: number } | null>(null);

  const credit = p.kind === "credit";
  const [creditDays, setCreditDays] = useState(opening.creditDays);
  // the supplier's account besides this bill: what we owe them from before, or an advance with them
  const besides = round2(supplierBalance - (p.total - paid));
  const oldDue = Math.max(0, besides);
  const heldAdvance = Math.max(0, -besides);
  // the Payment stage's rows: their account before this bill (an advance, or else the old due), the edited bill, Paid
  // originally, then the total under a line: still owed (+, Total due) or paid over (−, Total advance)
  // (credit: no originally row, so what was since settled on the bill is in their account's row, and the rows still add
  // up to the total)
  const shownBefore = credit ? round2(besides - paid) : besides;
  const accountBefore = {
    kind: shownBefore < 0 ? ("advance" as const) : ("due" as const),
    amount: Math.abs(shownBefore),
    unknown: false,
  };
  const totalLeft = round2(besides + total - paid);
  // cash, with the total changed: Want to pay, then To pay. Needed while there's a Total due; with a Total advance (or
  // nothing left) it may be left empty, and what's paid adds to the advance
  const paying = asksMoney && !credit;
  const payNeeded = paying && totalLeft > 0;
  // what's left of this bill (after what was paid towards it); an advance with them taken off it, as much as it takes
  const billLeft = Math.max(0, round2(total - paid));
  const setOff = paying ? Math.min(heldAdvance, billLeft) : 0;
  const dueNow = Math.max(0, totalLeft);
  // Want to pay: typed; it goes to the older dues first, then this bill; past both, an advance
  const [paidText, setPaidText] = useState("");
  const payNow = paying ? (parseAmount(paidText) ?? 0) : 0;
  const towardsOld = Math.min(payNow, oldDue);
  const towardsBill = Math.min(round2(payNow - towardsOld), billLeft);
  const advance = payNow > dueNow ? round2(payNow - dueNow) : 0;
  const dueLeft = Math.max(0, round2(dueNow - payNow));
  // an advance in it: asked once before going on ("Did you pay ₹X as advance?"), as a purchase's; asked again if the
  // advance changes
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
  // what moves now: what's paid
  const moving = payNow;
  // what we'll owe them after: credit, the change on top of what we owe; cash, less what's paid
  const after = round2(p.supplierBalance + rise - payNow);
  const owedAfter = Math.max(0, after);
  const advanceAfter = Math.max(0, -after);

  // where the money moves (the Source stage, as a purchase's): cash and every bank account, each put in by hand. Paid
  // out: never more than a place holds; coming back: no cap
  const [typedSplit, setTypedSplit] = useState<Record<string, string> | null>(null);
  const [bankModes, setBankModes] = useState<Record<string, BankMode | null>>({});
  const [refs, setRefs] = useState<Record<string, { mode: BankMode; text: string }>>({});
  const placeList = [
    { id: "cash", held: money?.cash ?? null },
    ...(money?.banks ?? []).map((b) => ({ id: b.id, held: b.available })),
  ];
  const split = typedSplit ?? {};
  const places: GridPlace[] = placeList.map((x) => {
    const b = money?.banks.find((y) => y.id === x.id);
    return {
      id: x.id,
      name: x.id === "cash" ? tc("cash") : b ? bankNameIn(b.bankName, locale) : "",
      sub: x.id === "cash" ? null : `••${b?.last4 ?? ""}`,
      held: x.held,
      text: split[x.id] ?? "",
      amount: Number(split[x.id]) || 0,
      mode: x.id === "cash" ? null : (bankModes[x.id] ?? null),
    };
  });
  const splitTotal = round2(places.reduce((a, x) => a + x.amount, 0));
  const banksUsed = places.filter((x) => x.id !== "cash" && x.amount > 0);
  const refOf = (id: string, m: BankMode | null) =>
    m && refs[id]?.mode === m ? refs[id]!.text : "";
  // the most that can be paid now: what cash and every bank account hold together
  const payCap = places.every((x) => x.held !== null)
    ? round2(places.reduce((a, x) => a + Math.max(0, x.held!), 0))
    : null;
  const overHeld = paying && places.some((x) => x.held !== null && x.amount > x.held);
  const splitOk =
    splitTotal === moving &&
    !overHeld &&
    banksUsed.every((x) => x.mode !== null && refOkFor(x.mode, refOf(x.id, x.mode)));
  // a source put in (or changed), and one taken out. By UPI, the supplier's UPI ID typed with it is kept too
  function putSource(id: string, part: { amount: number; mode: BankMode | null; ref: string }) {
    setTypedSplit((all) => ({ ...(all ?? {}), [id]: String(part.amount) }));
    setBankModes((all) => ({ ...all, [id]: part.mode }));
    setRefs((all) => {
      const rest = { ...all };
      delete rest[id];
      return part.mode ? { ...rest, [id]: { mode: part.mode, text: part.ref } } : rest;
    });
    if (part.mode === "upi" && typedUpiOk) {
      setUpiLeft(true);
      setUpiEditing(false);
    }
  }
  function clearSource(id: string) {
    putSource(id, { amount: 0, mode: null, ref: "" });
  }
  // what's paid changed: where it's from starts again
  function typePaid(text: string) {
    setPaidText(text);
    setTypedSplit(null);
    setBankModes({});
    setRefs({});
  }

  // an account paying by UPI, as a purchase's: the supplier's UPI ID (saved on them) fills the box; with none it's asked
  // in the card (it may be left empty), and a new one is kept on them. Once there's one, each card paying by UPI shows
  // the supplier's QR
  // (changed on the Supplier stage: as they are there. Their details changed there are kept, and saved only with the edit)
  const [supplierEdit, setSupplierEdit] = useState(opening.supplierEdit);
  const [supplierUpis, setSupplierUpis] = useState(
    opening.supplierEdit?.input.upiIds ?? p.supplier.upiIds,
  );
  const savedUpis = supplierUpis.map((u) => u.toLowerCase()).filter((u) => upiFormatOk(u));
  const [typedUpi, setTypedUpi] = useState(savedUpis[0] ?? "");
  const [upiLeft, setUpiLeft] = useState(false);
  const [upiEditing, setUpiEditing] = useState(false);
  const typedUpiShapeOk = upiFormatOk(typedUpi.trim());
  const typedUpiOk =
    typedUpiShapeOk &&
    (appOfUpi(typedUpi) !== null || savedUpis.includes(typedUpi.trim().toLowerCase()));
  const asksUpi = paying && banksUsed.some((x) => x.mode === "upi");
  const upiTypedBad = asksUpi && typedUpi.trim() !== "" && !typedUpiOk;
  function holdSupplier(kept: HeldPartyEdit) {
    setSupplierEdit(kept);
    const { upiIds } = kept.input;
    if (upiIds.join() === supplierUpis.join()) return;
    setSupplierUpis(upiIds);
    setTypedUpi(upiIds[0]?.toLowerCase() ?? "");
    setUpiLeft(false);
    setUpiEditing(false);
  }
  const upiKept =
    !upiEditing && typedUpiOk && (upiLeft || savedUpis.includes(typedUpi.trim().toLowerCase()));
  const qrItems: QrItem[] =
    !asksUpi || !typedUpiOk
      ? []
      : places
          .filter((x) => x.amount > 0 && x.mode === "upi")
          .map((x) => ({
            key: x.id,
            title: `${x.name} ${x.sub ?? ""}`.trim(),
            upiIds: [typedUpi.trim().toLowerCase()],
            payee: p.supplier.name,
            amount: x.amount,
          }));

  // when each stage is filled in; Next or Save tapped with something missing shows it in red
  const [tried, setTried] = useState(false);
  const today = indiaDay(new Date());
  const month = indiaDay(new Date(p.dateTime)).slice(0, 7);
  const monthEnd = indiaDay(
    new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0, 12)),
  );
  const dayMin = `${month}-01`;
  // with returns: not past the first one's day
  const capped = monthEnd < today ? monthEnd : today;
  const dayMax = p.firstReturnDate && p.firstReturnDate < capped ? p.firstReturnDate : capped;
  // cash: what's paid, then (Source beside it) where it's paid from (or comes into), the whole of it
  const amountOk = (!payNeeded || payNow > 0 || setOff > 0) && (payCap === null || payNow <= payCap);
  const complete: Record<EditStep, boolean> = {
    cart: costsOk,
    supplier: true,
    payment: credit
      ? creditDays === "" || Number(creditDays) <= 365
      : paying
        ? amountOk && (moving === 0 || (splitOk && !upiTypedBad))
        : true,
    bill: billNumberRight && !billBusy,
    details: billDay !== "",
  };
  const missingOf = (s: EditStep) =>
    s === "cart"
      ? te("missingCost")
      : s === "payment"
        ? credit
          ? t("missing.creditDays")
          : payCap !== null && payNow > payCap
            ? tpf("capOnly", { amount: rupees(payCap) })
            : !amountOk
              ? t("missing.paid")
              : upiTypedBad
                ? t("missing.upi")
                : splitTotal < moving
                  ? t("missing.left", { amount: rupees(round2(moving - splitTotal)) })
                  : t("missing.into")
        : s === "bill"
          ? !billNumberRight
            ? t("missing.billNumber")
            : t("missing.billUpload")
          : s === "details"
            ? t("missing.date")
            : "";

  // moving between stages: the phone's Back goes to the stage before
  const STEPS: EditStep[] = [
    "cart",
    "supplier",
    // (where it's paid from, or comes into, sits beside Payment)
    ...(asksMoney ? (["payment"] as const) : []),
    "bill",
    "details",
  ];
  const [at, setAt] = useState<EditStep>("cart");
  const current = STEPS.includes(at) ? at : "cart";
  const index = STEPS.indexOf(current);
  const firstOpen = STEPS.findIndex((s) => !complete[s]);
  const ready = firstOpen === -1;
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
  async function next() {
    if (!complete[current]) return guide();
    if (current === "payment" && !(await confirmAdvance())) return;
    show(STEPS[index + 1]!);
  }

  // leaving with a change made asks first (not after the save, which goes on to its success card)
  const changed =
    pricesChanged ||
    billNumber !== (p.supplierInvoiceNumber ?? "") ||
    billDay !== indiaDay(new Date(p.dateTime)) ||
    vehicle !== (p.vehicleNumber ?? "") ||
    remarks.trim() !== (p.remarks ?? "") ||
    billUrl !== p.invoiceUrl ||
    supplierEdit !== null;
  const { dialog: leaveDialog } = useLeaveGuard(!saved && changed, onDiscard);

  // the save: the new prices, the bill, vehicle and remarks, and what moves now
  const [saveKey] = useState(() => crypto.randomUUID());
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // the server's own words only where they say what to fix; anything else a plain message
  function saveErrorOf(err: unknown) {
    const e = err as { data?: { code?: string }; message?: string };
    const code = e?.data?.code;
    return code === undefined
      ? ts("errors.network")
      : code === "TOO_MANY_REQUESTS"
        ? ts("errors.busy")
        : (code === "BAD_REQUEST" || code === "CONFLICT" || code === "PRECONDITION_FAILED") &&
            e.message
          ? e.message
          : code === "NOT_FOUND"
            ? t("errors.gone")
            : t("errors.failed");
  }
  // refused because someone else changed the purchase meanwhile: which changes stay is asked, then the form opens again
  // on the purchase as it is now with them, to be checked and saved
  const editMoved = useEditMoved();
  const th = useTranslations("history.timeline.fields");
  const to = useTranslations("orders");
  async function askMoved() {
    const now = await reload();
    if (!now) return setSaveError(ts("errors.network"));
    const yours: PurchaseTyped = {
      lines,
      discount,
      freight,
      packing,
      loadingCharges,
      otherCharges,
      creditDays,
      billNumber,
      billUrl,
      day: billDay,
      vehicle,
      remarks,
      supplierEdit,
    };
    editMoved.ask({
      kind: "purchase",
      who: editorOf(p.lastEdit, now.lastEdit),
      fields: movedFields(p, now, yours, {
        packOf,
        cost: to("costGst"),
        bill: {
          photo: t("billPhoto"),
          original: te("originalBill"),
          updated: te("updatedBill"),
          number: t("billNumber"),
        },
        label: (f) => th(f as "date"),
        days: (v) => (v === "" ? th("noPeriod") : th("days", { n: Number(v) })),
        locale,
      }),
      done: (side) => onReopen(now, mergeTyped(now, yours, packOf, side)),
    });
  }
  async function save() {
    // nothing changed: nothing saved, no edit recorded; straight back to the purchase
    if (!changed) {
      router.replace(`/history/${p.transactionId}`);
      return;
    }
    if (!ready) {
      setAt(STEPS[firstOpen]!);
      return guide();
    }
    if (!(await confirmAdvance())) return;
    setSaving(true);
    setSaveError(null);
    try {
      const done = await saveEdit({
        transactionId: p.transactionId,
        saveKey,
        seen: p.seen,
        supplierEdit: supplierEdit?.input ?? null,
        // their balance as shown (debit +, as the server compares it): changed meanwhile, the edit is refused and told
        supplierBalanceSeen: -supplierBalance,
        dateTime: momentOf(billDay),
        supplierInvoiceNumber: billNumber.trim(),
        lines: lines.map((l) => ({ productId: l.productId, rateBeforeGst: rateOf(l) / 100 })),
        discount: discountPaise / 100,
        freightCharges: paise(freight) / 100,
        packingCharges: paise(packing) / 100,
        loadingCharges: paise(loadingCharges) / 100,
        otherCharges: paise(otherCharges) / 100,
        kind: p.kind,
        creditPeriodDays: credit && creditDays !== "" ? Number(creditDays) : null,
        advanceSetOff: setOff > 0,
        supplierUpiId:
          asksUpi && typedUpiOk && !savedUpis.includes(typedUpi.trim().toLowerCase())
            ? typedUpi.trim().toLowerCase()
            : null,
        cashAmount: moving > 0 ? (places[0]?.amount ?? 0) : 0,
        bankParts:
          moving > 0
            ? banksUsed.map((x) => ({
                bankDetailsId: x.id,
                amount: x.amount,
                mode: x.mode!,
                referenceNumber: refOf(x.id, x.mode).trim() || null,
              }))
            : [],
        vehicleNumber: vehicle.trim() || null,
        remarks: remarks.trim() || null,
        invoiceUrl: billUrl,
      });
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
      if (now !== null) {
        setBalanceMoved({ was: -supplierBalance, now });
        setSupplierBalance(-now);
        return;
      }
      setSaveError(saveErrorOf(err));
    }
  }
  // the alert's one answer: back to Payment, to check it with the new balance
  function checkPayment() {
    setBalanceMoved(null);
    show("payment");
  }

  return {
    discount,
    setDiscount,
    freight,
    setFreight,
    packing,
    setPacking,
    loadingCharges,
    setLoadingCharges,
    otherCharges,
    setOtherCharges,
    grossTotal,
    amountsLocked,
    t,
    te,
    ts,
    tc,
    tpf,
    locale,
    purchase: p,
    packOf,
    savedLine,
    sizeOf,
    lines,
    putLine,
    figures,
    cardFor,
    setCardFor,
    itemsTotal,
    total,
    paid,
    credit,
    creditDays,
    setCreditDays,
    payNeeded,
    paying,
    moving,
    oldDue,
    heldAdvance,
    billLeft,
    setOff,
    accountBefore,
    totalLeft,
    dueNow,
    paidText,
    typePaid,
    payNow,
    payCap,
    towardsOld,
    towardsBill,
    advance,
    askingAdvance,
    supplierEdit,
    holdSupplier,
    dueLeft,
    owedAfter,
    advanceAfter,
    places,
    putSource,
    clearSource,
    refOf,
    asksUpi,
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
    splitTotal,
    billNumber,
    setBillNumber,
    billDay,
    setBillDay,
    billUrl,
    changeBill,
    billNumberNeeded,
    billNumberRight,
    setBillBusy,
    dayMin,
    dayMax,
    vehicle,
    setVehicle,
    remarks,
    setRemarks,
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
    leaveDialog,
    save,
    saving: saving || editSaving,
    saveError,
    balanceMoved,
    checkPayment,
    editMovedDialog: editMoved.dialog,
  };
}

export type PurchaseEditState = ReturnType<typeof usePurchaseEditState>;

const PurchaseEditContext = createContext<PurchaseEditState | null>(null);
export const PurchaseEditProvider = PurchaseEditContext.Provider;

export function usePurchaseEdit() {
  const value = useContext(PurchaseEditContext);
  if (!value) throw new Error("usePurchaseEdit is used outside PurchaseEditProvider");
  return value;
}
