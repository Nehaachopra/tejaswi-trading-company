import { dayInWords } from "~/components/ui/date-input";
import { rupees } from "~/lib/format";
import { parseAmount, unitsIn } from "~/lib/price";
import type { PurchaseForEdit } from "~/providers/purchase-edit";

import { indiaDay } from "../../account/balance";
import type { HeldPartyEdit } from "../../account/party/party-sheet";
import type { Pack, ProductGroup } from "../../product/products/product-tile";
import { type OrderLine, settleLine } from "../order/new/state";
import type { MovedField, Side } from "../shared/edit-moved";
import { shownProduct } from "../shared/order-moves";

const round2 = (n: number) => Math.round(n * 100) / 100;

// one item's cost as typed: per unit with GST, the pack before GST, or the pack with GST (each fills the others)
export type CostLine = Omit<OrderLine, "quantity">;

// everything typed on an edited purchase (its payment aside): as saved when it opens, and carried over when it opens
// again because someone else changed the purchase meanwhile
export type PurchaseTyped = {
  lines: CostLine[];
  discount: string;
  freight: string;
  packing: string;
  loadingCharges: string;
  otherCharges: string;
  creditDays: string;
  billNumber: string;
  billUrl: string | null;
  day: string;
  vehicle: string;
  remarks: string;
  // the supplier's details changed here, saved with the edit
  supplierEdit: HeldPartyEdit | null;
};

type PackOf = (id: string) => { group: ProductGroup; pack: Pack } | null;

// the purchase as saved
export function typedOf(p: PurchaseForEdit, packOf: PackOf): PurchaseTyped {
  const text = (n: number) => (n > 0 ? String(n) : "");
  return {
    lines: p.lines.map((l) => {
      const pack = packOf(l.productId)?.pack;
      return settleLine(
        {
          productId: l.productId,
          unitGst: "",
          price: String(l.rateBeforeGst),
          priceGst: "",
          from: "price",
          quantity: "1",
        },
        pack ? unitsIn(pack) : 1,
        l.gstRate,
      );
    }),
    discount: text(p.discount),
    freight: text(p.freightCharges),
    packing: text(p.packingCharges),
    loadingCharges: text(p.loadingCharges),
    otherCharges: text(p.otherCharges),
    creditDays: p.creditPeriodDays === null ? "" : String(p.creditPeriodDays),
    billNumber: p.supplierInvoiceNumber ?? "",
    billUrl: p.invoiceUrl,
    day: indiaDay(new Date(p.dateTime)),
    vehicle: p.vehicleNumber ?? "",
    remarks: p.remarks ?? "",
    supplierEdit: null,
  };
}

// an item's rate before GST, in paise: a cost left as it was (or typed again as it was saved, before GST or with it)
// keeps the saved rate to the paisa, so re-typing it never counts as a change
export function rateOf(p: PurchaseForEdit, l: CostLine) {
  const s = p.lines.find((x) => x.productId === l.productId)!;
  const typed = parseAmount(l.price);
  if (typed === null) return 0;
  const savedGst = round2(s.rateBeforeGst * (1 + s.gstRate / 100));
  const same =
    round2(typed) === round2(s.rateBeforeGst) ||
    (l.from !== "price" && round2(parseAmount(l.priceGst) ?? -1) === savedGst);
  return same ? Math.round(s.rateBeforeGst * 100) : Math.round(typed * 100);
}

const AMOUNTS = ["discount", "freight", "packing", "loadingCharges", "otherCharges"] as const;
// what History calls each
const AMOUNT_LABELS = {
  discount: "discount",
  freight: "freight",
  packing: "packing",
  loadingCharges: "loading",
  otherCharges: "other",
} as const;
// an amount typed, compared as a number
const amountOf = (text: string) => String(parseAmount(text) ?? 0);
// an item a return has locked: as saved, never asked
const isLocked = (p: PurchaseForEdit, id: string) => p.lockedLines.some((l) => l.productId === id);

// the purchase changed by someone else meanwhile: each field as this form opened it, as saved now, and as typed here.
// What a return made since locks isn't asked: it stays as saved
export function movedFields(
  opened: PurchaseForEdit,
  live: PurchaseForEdit,
  yours: PurchaseTyped,
  words: {
    packOf: PackOf;
    cost: string;
    // the bill's photo, and which one it is; its number
    bill: { photo: string; original: string; updated: string; number: string };
    label: (field: string) => string;
    days: (text: string) => string;
    locale: string;
  },
): MovedField[] {
  const was = typedOf(opened, words.packOf);
  const theirs = typedOf(live, words.packOf);
  const plain = (v: string) => v || "–";
  const three = (pick: (t: PurchaseTyped) => string) => ({
    was: pick(was),
    theirs: pick(theirs),
    yours: pick(yours),
  });
  // an item's rate in paise, shown as the pack's cost with GST
  const costOf = (p: PurchaseForEdit, t: PurchaseTyped, id: string) => {
    const l = t.lines.find((x) => x.productId === id);
    return l ? String(rateOf(p, l)) : "0";
  };
  const items = live.lines.flatMap((l): MovedField[] => {
    const id = l.productId;
    const product = words.packOf(id);
    if (!product || isLocked(live, id)) return [];
    return [
      {
        key: id,
        label: words.cost,
        item: shownProduct(product),
        was: costOf(opened, was, id),
        theirs: costOf(live, theirs, id),
        yours: costOf(opened, yours, id),
        show: (v) => rupees(round2((Number(v) / 100) * (1 + l.gstRate / 100))),
      },
    ];
  });
  const amounts = (live.firstReturnDate === null ? AMOUNTS : []).map((k): MovedField => ({
    key: k,
    label: words.label(AMOUNT_LABELS[k]),
    ...three((t) => amountOf(t[k])),
    show: (v) => rupees(Number(v)),
  }));
  return [
    ...items,
    ...amounts,
    {
      key: "creditDays",
      label: words.label("creditPeriod"),
      ...three((t) => t.creditDays),
      show: words.days,
    },
    {
      key: "billUrl",
      label: words.bill.photo,
      ...three((t) => t.billUrl ?? ""),
      show: (v) =>
        v === "" ? "–" : v === opened.invoiceUrl ? words.bill.original : words.bill.updated,
    },
    { key: "billNumber", label: words.bill.number, ...three((t) => t.billNumber), show: plain },
    { key: "vehicle", label: words.label("vehicle"), ...three((t) => t.vehicle), show: plain },
    {
      key: "remarks",
      label: words.label("remarks"),
      ...three((t) => t.remarks.trim()),
      show: plain,
    },
    {
      key: "day",
      label: words.label("date"),
      ...three((t) => t.day),
      show: (v) => (v ? dayInWords(v, words.locale) : "–"),
    },
  ];
}

// the form to open again with: each field from them or from here, what's locked as saved now
export function mergeTyped(
  live: PurchaseForEdit,
  yours: PurchaseTyped,
  packOf: PackOf,
  sideOf: (key: string) => Side,
): PurchaseTyped {
  const theirs = typedOf(live, packOf);
  const from = (key: string) => (sideOf(key) === "theirs" ? theirs : yours);
  const returned = live.firstReturnDate;
  const amount = (k: (typeof AMOUNTS)[number]) => (returned ? theirs : from(k))[k];
  const day = from("day").day;
  return {
    lines: theirs.lines.map((l) =>
      isLocked(live, l.productId)
        ? l
        : (from(l.productId).lines.find((x) => x.productId === l.productId) ?? l),
    ),
    discount: amount("discount"),
    freight: amount("freight"),
    packing: amount("packing"),
    loadingCharges: amount("loadingCharges"),
    otherCharges: amount("otherCharges"),
    creditDays: from("creditDays").creditDays,
    billNumber: from("billNumber").billNumber,
    billUrl: from("billUrl").billUrl,
    // (never past its first return)
    day: returned && day > returned ? theirs.day : day,
    vehicle: from("vehicle").vehicle,
    remarks: from("remarks").remarks,
    supplierEdit: yours.supplierEdit,
  };
}
