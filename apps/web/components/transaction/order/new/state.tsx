"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { createContext, useContext, useState } from "react";

import { packLabel } from "~/lib/format";
import { asField, parseAmount, unitsIn } from "~/lib/price";
import { useLeaveGuard } from "~/lib/use-leave-guard";
import { usePurchaseOrderData } from "~/providers/purchase-order";

import { indiaDay } from "../../../account/balance";
import { addressProblems, type AddressDraft, draftInput, draftOk, emptyAddress, emptyDraft, type PartyDraft } from "../../../account/party/party-fields";
import { type PickedLedger, useSameNameConfirm } from "../../../account/party/same-name";
import type { LedgerChoice } from "../../pickers/ledger-picker";
import { usePhoneMatches } from "../../pickers/party-finder";
import type { Pack, ProductGroup } from "../../../product/products/product-tile";
import { productTitle } from "../../../product/products/product-tile";
import { moveCard, useCardHistory } from "../../shared/card-steps";

// the cards, in order: the products on the order, the totals, the supplier (a sale's customer), then the dates, remarks
// and Save. Purchase or sale is picked on Home, each with its own page
export type OrderStep = "products" | "totals" | "supplier" | "details";
const ALL_STEPS: OrderStep[] = ["products", "totals", "supplier", "details"];

// one item on the order, as typed: the price with GST per kg (or l, box, piece), the pack's price before GST and its
// price with GST fill each other in; `from` is the one typed last, which the figures follow
export type PriceField = "unitGst" | "price" | "priceGst";
export type OrderLine = { productId: string; unitGst: string; price: string; priceGst: string; from: PriceField; quantity: string };

// an order being changed, as the form starts from it: its kind and id, its date, the items as typed (with how many of
// each have moved, which an item can't go below, and for a sale how many it holds now, free again for it), the discount,
// expected day and remarks (who it's with can't change)
export type OrderEditSeed = {
  kind: "purchase" | "sale";
  id: string;
  orderDate: string;
  lines: OrderLine[];
  moved: Record<string, number>;
  held: Record<string, number>;
  discount: string;
  expected: string;
  remarks: string;
};

// a pack size not on the order yet: nothing typed, quantity 1
export const emptyLine = (productId: string): OrderLine => ({ productId, unitGst: "", price: "", priceGst: "", from: "priceGst", quantity: "1" });

const round2 = (v: number) => Math.round(v * 100) / 100;

// an item's figures, in paise: the pack's rate before GST (from what was typed last), its value, GST and total
export function lineFigures(line: OrderLine, packSize: number, gstPercent: number | null) {
  const qty = Number(line.quantity) || 0;
  const gst = gstPercent ?? 0;
  const typed = Number(line[line.from]) || 0;
  const rate =
    line.from === "unitGst"
      ? Math.round((typed * packSize * 100 * 100) / (100 + gst))
      : line.from === "price"
        ? Math.round(typed * 100)
        : Math.round((typed * 100 * 100) / (100 + gst));
  const value = rate * qty;
  const tax = Math.round((value * gst) / 100);
  return { rate, value, tax, total: value + tax };
}

// after one of the three changes, work out the other two from it
export function settleLine(line: OrderLine, packSize: number, gstPercent: number | null): OrderLine {
  const gst = gstPercent ?? 0;
  const typed = parseAmount(line[line.from]);
  if (typed == null) return { ...line, unitGst: line.from === "unitGst" ? line.unitGst : "", price: line.from === "price" ? line.price : "", priceGst: line.from === "priceGst" ? line.priceGst : "" };
  // the pack's price before GST, from whichever was typed
  const price =
    line.from === "unitGst" ? (typed * packSize) / (1 + gst / 100) : line.from === "price" ? typed : typed / (1 + gst / 100);
  return {
    ...line,
    unitGst: line.from === "unitGst" ? line.unitGst : asField(round2((price * (1 + gst / 100)) / packSize)),
    price: line.from === "price" ? line.price : asField(round2(price)),
    priceGst: line.from === "priceGst" ? line.priceGst : asField(round2(price * (1 + gst / 100))),
  };
}

// everything the new-order form holds and works out, for a purchase or a sale order (`kind`, from the page). Made once
// in OrderEntry; every card reads it with useOrderEntry()
export function useOrderEntryState({
  kind,
  isAdmin,
  onDiscard,
  edit = null,
}: {
  kind: "purchase" | "sale";
  isAdmin: boolean;
  onDiscard: () => void;
  edit?: OrderEditSeed | null;
}) {
  const t = useTranslations("orders");
  const router = useRouter();
  const { products, categories, suppliers, loading, loadFailed, retryLoad, saveOrder, saveSaleOrder, updateOrder, updateSaleOrder, saving: creating, saved } = usePurchaseOrderData();
  // the cards: an order being changed keeps who it's with, so it has no Supplier (Customer) card
  const STEPS: OrderStep[] = edit ? ALL_STEPS.filter((s) => s !== "supplier") : ALL_STEPS;

  // the answers (an order being changed starts from what it has)
  const [lines, setLines] = useState<OrderLine[]>(edit?.lines ?? []);
  // the supplier, as a payment picks one: found in the search, or new (its details typed on the card)
  const [supplierPick, setSupplierPick] = useState<LedgerChoice>(null);
  const [newSupplier, setNewSupplier] = useState<PartyDraft>(() => emptyDraft());
  // a sale's customer not yet one of ours: a name, an optional phone and where to deliver, kept on the order
  const [newCustomer, setNewCustomer] = useState<{ name: string; phone: string; address: AddressDraft }>(() => ({ name: "", phone: "", address: emptyAddress(true) }));
  // what has moved of each item (arrived, or gone out): it can't go below that or come off; nothing for a new order
  const movedOf = (productId: string) => edit?.moved[productId] ?? 0;
  // a sale order being changed: what it holds of an item now, free again for it when it's saved
  const heldOf = (productId: string) => (edit?.kind === "sale" ? (edit.held[productId] ?? 0) : 0);
  const sale = kind === "sale";
  // the order is dated the day it's made; the server sets it, this only shows it
  const [orderDate] = useState(() => edit?.orderDate ?? indiaDay(new Date()));
  const [expected, setExpected] = useState(edit?.expected ?? "");
  const [remarks, setRemarks] = useState(edit?.remarks ?? "");
  // one discount on the whole order, in rupees, off the total after GST
  const [discount, setDiscount] = useState(edit?.discount ?? "");
  // made when the form opens: a second save with it (a retry after the connection dropped) gets the first one's result
  const [saveKey] = useState(() => crypto.randomUUID());
  const [saveError, setSaveError] = useState<string | null>(null);
  // Next or Save was tapped with something missing: what's missing shows in red
  const [tried, setTried] = useState(false);

  // each pack size with its product, to find an item's name, photo and GST %
  const packs = new Map<string, { group: ProductGroup; pack: Pack }>();
  for (const group of products ?? []) for (const pack of group.packs) packs.set(pack.productId, { group, pack });
  const packOf = (id: string) => packs.get(id) ?? null;
  const nameOf = (id: string) => {
    const p = packOf(id);
    return p ? `${productTitle(p.group)} ${packLabel(p.pack.packSize, p.pack.packSizeCode, p.pack.packCount)}` : "";
  };

  // the items, worked out
  const figures = lines.map((l) => {
    const p = packOf(l.productId)?.pack;
    return lineFigures(l, p ? unitsIn(p) : 1, p?.gstPercent ?? null);
  });
  // the items' value before GST and the GST on it; then the discount comes off that total (never more than the value
  // before GST), as the server works it out
  const subtotal = figures.reduce((a, f) => a + f.value, 0);
  const tax = figures.reduce((a, f) => a + f.tax, 0);
  const off = Math.min(Math.round((parseAmount(discount) ?? 0) * 100), subtotal);
  const itemsValue = subtotal / 100;
  const gstValue = tax / 100;
  // before the discount
  const withGst = (subtotal + tax) / 100;
  const discountValue = off / 100;
  // what the order comes to, rounded to the rupee (the difference is Round off), as the server does
  const figured = subtotal + tax - off;
  const totalPaise = Math.round(figured / 100) * 100;
  const roundOff = (totalPaise - figured) / 100;
  const total = totalPaise / 100;
  // the table's total: the items with GST, before the discount
  const linesTotal = figures.reduce((a, f) => a + f.total, 0) / 100;
  const lineOk = (l: OrderLine) => (Number(l[l.from]) || 0) > 0 && (Number(l.quantity) || 0) >= 1;
  // an item whose product has no GST % yet can't be ordered (the server takes it from there)
  const noGst = lines.find((l) => packOf(l.productId)?.pack.gstPercent == null);
  // the supplier picked (its party), or a new one: a phone already someone's shows them instead
  const supplierId = supplierPick?.kind === "ledger" ? supplierPick.ledger.referenceId : null;
  const supplier = supplierPick?.kind === "ledger" ? supplierPick.ledger : null;
  const phoneMatches = usePhoneMatches(newSupplier.phone, "customer");
  const supplierMatch = !sale && supplierPick?.kind === "party" && phoneMatches.length > 0 ? phoneMatches[0]! : null;
  // a sale's new customer: a phone one of ours already has shows them instead
  const customerMatches = usePhoneMatches(newCustomer.phone, "customer");
  const customerMatch = sale && supplierPick?.kind === "party" && customerMatches.length > 0 ? customerMatches[0]! : null;
  // a party with the same name in the same town asks before it's added again
  const sameName = useSameNameConfirm();

  // change the items: put one on (or change it, from the line card), or take it off
  const putLine = (line: OrderLine) =>
    setLines((all) => (all.some((l) => l.productId === line.productId) ? all.map((l) => (l.productId === line.productId ? line : l)) : [...all, line]));
  // (one with some already moved stays on)
  const removeLine = (productId: string) => {
    if (movedOf(productId) > 0) return;
    setLines((all) => all.filter((l) => l.productId !== productId));
  };

  // when each card is filled in
  const complete: Record<OrderStep, boolean> = {
    products: lines.length > 0 && lines.every(lineOk) && !noGst,
    totals: true,
    supplier:
      supplierId !== null ||
      (supplierPick?.kind === "party" &&
        (sale
          ? !customerMatch &&
            newCustomer.name.trim() !== "" &&
            // the phone optional, a whole mobile number when typed
            (newCustomer.phone === "" || /^[6-9]\d{9}$/.test(newCustomer.phone)) &&
            !Object.values(addressProblems(newCustomer.address)).some(Boolean)
          : !supplierMatch && draftOk(newSupplier, true, true))),
    details: orderDate !== "" && (expected === "" || expected >= orderDate),
  };
  const [at, setAt] = useState<OrderStep>(STEPS[0]!);
  const current = at;
  const index = STEPS.indexOf(current);
  const firstOpen = STEPS.findIndex((s) => !complete[s]);
  const ready = firstOpen === -1;
  const reachable = (s: OrderStep) => STEPS.indexOf(s) <= (ready ? STEPS.length - 1 : firstOpen);
  // the line card over the page: the pack size being added or changed
  const [cardFor, setCardFor] = useState<string | null>(null);
  // phones: the summary folded into a bar above the card
  const [summaryOpen, setSummaryOpen] = useState(false);

  // the phone's Back goes to the card before
  const remember = useCardHistory<OrderStep>(STEPS[0]!, (card) => {
    moveCard(() => {
      setTried(false);
      setAt(card);
    }, true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
  function show(step: OrderStep) {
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
    setTimeout(() => document.querySelector<HTMLElement>('main section [aria-invalid="true"]')?.focus(), 50);
  }
  function next() {
    if (!complete[current]) return guide();
    show(STEPS[index + 1]!);
  }

  // a sale's party step is its Customer
  const stepName = (s: OrderStep) => (s === "supplier" && sale ? t("steps.customer") : t(`steps.${s}`));
  // what the card still needs, once Next or Save was tapped
  const missingOf = (s: OrderStep) =>
    s === "products"
      ? lines.length === 0
        ? t("missing.products")
        : noGst
          ? t("missing.noGst", { name: nameOf(noGst.productId) })
          : t("missing.lines")
      : s === "supplier"
        ? t(sale ? "missing.customer" : "missing.supplier")
        : s === "details"
          ? orderDate === ""
            ? t("missing.date")
            : t("missing.expected")
          : null;

  // leaving with something entered asks first (not after a save, which goes on to its own page)
  const { dialog: leaveDialog } = useLeaveGuard(!saved && (lines.length > 0 || supplierPick !== null || remarks !== ""), onDiscard);

  // Save tapped and still working: the button says so and can't be tapped again
  const [saving, setSaving] = useState(false);
  async function save() {
    if (!ready) {
      setAt(STEPS[firstOpen]!);
      return guide();
    }
    // someone new with the same name in the same town as one already added: asked first (not on an edit)
    // (a phone or short name added there goes into the save and the form; Use them picks the saved one instead; a
    // customer kept on a sale order has no short name, so only a phone is asked)
    const usePick = { onUse: (ledger: PickedLedger) => setSupplierPick({ kind: "ledger", ledger }) };
    const supplierNow = !edit && !sale && supplierPick?.kind === "party" ? await sameName.confirm(newSupplier, null, usePick) : newSupplier;
    if (!supplierNow) return;
    setNewSupplier(supplierNow);
    const customerNow =
      !edit && sale && supplierPick?.kind === "party"
        ? await sameName.confirm({ ...emptyDraft(), name: newCustomer.name, phone: newCustomer.phone, addresses: [newCustomer.address] }, null, { ...usePick, phoneOnly: true })
        : null;
    if (!edit && sale && supplierPick?.kind === "party" && !customerNow) return;
    const customer = customerNow ? { ...newCustomer, phone: customerNow.phone } : newCustomer;
    if (customerNow) setNewCustomer(customer);
    setSaving(true);
    setSaveError(null);
    const items = lines.map((l, i) => ({ productId: l.productId, quantity: Number(l.quantity), rateBeforeGst: figures[i]!.rate / 100, discount: 0 }));
    // the customer as a sale order keeps it: a name (and phone) with where to deliver, for someone not one of ours
    const keptCustomer =
      supplierPick?.kind === "party"
        ? {
            name: newCustomer.name.trim(),
            phone: customer.phone === "" ? null : customer.phone,
            address: {
              addressLine1: newCustomer.address.addressLine1.trim(),
              landmark: newCustomer.address.landmark.trim(),
              city: newCustomer.address.city.trim(),
              district: newCustomer.address.district.trim(),
              state: newCustomer.address.state.trim(),
              stateCode: newCustomer.address.stateCode!,
              postalCode: newCustomer.address.postalCode,
            },
          }
        : null;
    try {
      // an order being changed: saved over, then back to its own page (replace, so Back doesn't land on the form)
      if (edit) {
        const fields = { id: edit.id, expectedDeliveryDate: expected || null, lines: items, orderDiscount: discountValue, remarks: remarks.trim() || null };
        if (sale) await updateSaleOrder(fields);
        else await updateOrder(fields);
        router.replace(`/order/${edit.kind}/${edit.id}`);
        return;
      }
      // a sale: to the customer picked, or a name (and phone) kept on the order; on to its own page
      if (sale) {
        const order = await saveSaleOrder({
          saveKey,
          partyId: supplierId,
          customer: keptCustomer,
          expectedDeliveryDate: expected || null,
          lines: items,
          orderDiscount: discountValue,
          remarks: remarks.trim() || null,
        });
        router.replace(`/transaction/order/sale/${order.id}`);
        return;
      }
      const order = await saveOrder({
        saveKey,
        partyId: supplierId,
        newSupplier: supplierPick?.kind === "party" ? draftInput(supplierNow) : null,
        expectedDeliveryDate: expected || null,
        lines: items,
        orderDiscount: discountValue,
        remarks: remarks.trim() || null,
      });
      // on to its own page; replace, so going back doesn't land on the filled form
      router.replace(`/transaction/order/${order.id}`);
    } catch (err) {
      setSaving(false);
      const code = (err as { data?: { code?: string } })?.data?.code;
      setSaveError(
        t(
          code === undefined
            ? "errors.network"
            : code === "TOO_MANY_REQUESTS"
              ? "errors.busy"
              : code === "BAD_REQUEST"
                ? "errors.check"
                : code === "NOT_FOUND" || code === "PRECONDITION_FAILED"
                  ? "errors.gone"
                  : "errors.failed",
        ),
      );
    }
  }

  return {
    t,
    loading,
    loadFailed,
    retryLoad,
    products: products ?? [],
    categories: categories ?? [],
    suppliers: suppliers ?? [],
    creating,
    isAdmin,
    editing: edit !== null,
    movedOf,
    heldOf,
    kind,
    lines,
    figures,
    putLine,
    cardFor,
    setCardFor,
    removeLine,
    packOf,
    nameOf,
    itemsValue,
    discount,
    setDiscount,
    discountValue,
    gstValue,
    withGst,
    roundOff,
    total,
    linesTotal,
    supplierPick,
    setSupplierPick,
    newSupplier,
    setNewSupplier,
    newCustomer,
    setNewCustomer,
    supplierMatch,
    customerMatch,
    supplier,
    sameNameDialog: sameName.dialog,
    setTried,
    orderDate,
    expected,
    setExpected,
    remarks,
    setRemarks,
    saveError,
    tried,
    complete,
    steps: STEPS,
    current,
    index,
    reachable,
    summaryOpen,
    setSummaryOpen,
    stepName,
    missingOf,
    leaveDialog,
    show,
    next,
    saving: saving || creating,
    save,
  };
}

export type OrderEntryState = ReturnType<typeof useOrderEntryState>;

const OrderEntryContext = createContext<OrderEntryState | null>(null);
export const OrderEntryProvider = OrderEntryContext.Provider;

export function useOrderEntry() {
  const value = useContext(OrderEntryContext);
  if (!value) throw new Error("useOrderEntry is used outside OrderEntryProvider");
  return value;
}
