import { dayInWords } from "~/components/ui/date-input";
import { rupees, titleCase } from "~/lib/format";
import { parseAmount } from "~/lib/price";
import type { SaleForEdit } from "~/providers/sale-edit";

import { indiaDay } from "../../account/balance";
import {
  type AddressDraft,
  blank as blankAddress,
  emptyAddress,
  emptyDraft as emptyParty,
  type PartyDraft,
} from "../../account/party/party-fields";
import type { StateCode } from "../../account/party/party-kinds";
import type { HeldPartyEdit } from "../../account/party/party-sheet";
import type { Pack, ProductGroup } from "../../product/products/product-tile";
import type { MovedField, Side } from "../shared/edit-moved";
import { shownProduct } from "../shared/order-moves";

const round2 = (n: number) => Math.round(n * 100) / 100;

// everything typed on an edited sale (its payment aside): as saved when it opens, and carried over when it opens again
// because someone else changed the sale meanwhile
export type SaleTyped = {
  // each item's price with GST
  prices: Record<string, string>;
  discount: string;
  transport: string;
  packing: string;
  loadingCharges: string;
  creditDays: string;
  day: string;
  vehicle: string;
  // a walk-in's details, kept on the sale
  buyer: PartyDraft;
  // a saved customer's details changed here, saved with the edit
  customerEdit: HeldPartyEdit | null;
};

// a walk-in as the customer form takes them: the sale's name, phone and email, and its typed addresses (billed at the
// first, sent to the second when it went elsewhere)
function walkInParty(sale: SaleForEdit): PartyDraft {
  const typed = (p: SaleForEdit["shipTo"] | null): AddressDraft | null =>
    p && "address" in p
      ? {
          ...emptyAddress(true),
          addressLine1: p.address.addressLine1,
          landmark: p.address.landmark,
          city: p.address.city,
          district: p.address.district,
          state: p.address.state,
          stateCode: p.address.stateCode as StateCode,
          postalCode: p.address.postalCode,
          gstin: p.address.gstin ?? "",
        }
      : null;
  const bill = typed(sale.billTo);
  const ship = typed(sale.shipTo);
  // (the GSTIN is kept with the billing address only)
  const placeOf = (a: AddressDraft) => JSON.stringify({ ...a, key: "", gstin: "" });
  const same = bill && ship && placeOf(bill) === placeOf(ship);
  const addresses = [bill ?? ship, !same && bill ? ship : null].filter(
    (a): a is AddressDraft => a !== null,
  );
  return {
    ...emptyParty(),
    name: sale.buyer?.name ?? "",
    phone: sale.buyer?.phone ?? "",
    email: sale.buyer?.email ?? "",
    ...(addresses.length > 0
      ? { addresses: addresses.map((a, i) => ({ ...a, isDefault: i === 0 })) }
      : {}),
  };
}

// what a sale keeps of a walk-in, to tell whether any of it changed
export const buyerText = (d: PartyDraft) =>
  JSON.stringify([
    d.name.trim(),
    d.phone,
    d.email.trim(),
    d.addresses.filter((a) => !blankAddress(a)).map((a) => ({ ...a, key: "" })),
  ]);

// that, as it's read: the name, phone, email and each address
function buyerRead(text: string) {
  const [name, phone, email, addresses] = JSON.parse(text) as [
    string,
    string,
    string,
    AddressDraft[],
  ];
  const places = addresses.flatMap((a) => [
    a.addressLine1,
    a.landmark,
    a.city,
    a.postalCode,
    a.gstin,
  ]);
  return [titleCase(name), phone, email, ...places].filter(Boolean).join(", ") || "–";
}

// the sale as saved (each item's price with GST, at the GST % it was sold at)
export function typedOf(sale: SaleForEdit): SaleTyped {
  const text = (n: number) => (n > 0 ? String(n) : "");
  return {
    prices: Object.fromEntries(
      sale.lines.map((l) => [l.productId, String(round2(l.rateBeforeGst * (1 + l.gstRate / 100)))]),
    ),
    discount: text(sale.discount),
    transport: text(sale.transportCharges),
    packing: text(sale.packingCharges),
    loadingCharges: text(sale.loadingCharges),
    creditDays: sale.creditPeriodDays === null ? "" : String(sale.creditPeriodDays),
    day: indiaDay(new Date(sale.dateTime)),
    vehicle: sale.vehicleNumber ?? "",
    buyer: walkInParty(sale),
    customerEdit: null,
  };
}

const AMOUNTS = ["discount", "transport", "packing", "loadingCharges"] as const;
// an amount typed, compared as a number
const amountOf = (text: string) => String(parseAmount(text) ?? 0);
// an item a return has locked: as saved, never asked
const isLocked = (sale: SaleForEdit, id: string) =>
  sale.lockedLines.some((l) => l.productId === id);

// the sale changed by someone else meanwhile: each field as this form opened it, as saved now, and as typed here. What
// a return made since locks isn't asked: it stays as saved
export function movedFields(
  opened: SaleForEdit,
  live: SaleForEdit,
  yours: SaleTyped,
  words: {
    packOf: (id: string) => { group: ProductGroup; pack: Pack } | null;
    price: string;
    label: (field: string) => string;
    days: (text: string) => string;
    locale: string;
  },
): MovedField[] {
  const was = typedOf(opened);
  const theirs = typedOf(live);
  const money = (v: string) => rupees(Number(v));
  const three = (pick: (t: SaleTyped) => string) => ({
    was: pick(was),
    theirs: pick(theirs),
    yours: pick(yours),
  });
  const items = live.lines.flatMap((l): MovedField[] => {
    const product = words.packOf(l.productId);
    if (!product || isLocked(live, l.productId)) return [];
    return [
      {
        key: l.productId,
        label: words.price,
        item: shownProduct(product),
        ...three((t) => amountOf(t.prices[l.productId] ?? "")),
        show: money,
      },
    ];
  });
  const amounts = (live.firstReturnDate === null ? AMOUNTS : []).map((k): MovedField => ({
    key: k,
    label: words.label(k === "loadingCharges" ? "loading" : k),
    ...three((t) => amountOf(t[k])),
    show: money,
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
      key: "buyer",
      label: words.label("customer"),
      ...three((t) => buyerText(t.buyer)),
      show: buyerRead,
    },
    {
      key: "vehicle",
      label: words.label("vehicle"),
      ...three((t) => t.vehicle),
      show: (v) => v || "–",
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
  live: SaleForEdit,
  yours: SaleTyped,
  sideOf: (key: string) => Side,
): SaleTyped {
  const theirs = typedOf(live);
  const from = (key: string) => (sideOf(key) === "theirs" ? theirs : yours);
  const returned = live.firstReturnDate;
  const amount = (k: (typeof AMOUNTS)[number]) => (returned ? theirs : from(k))[k];
  const day = from("day").day;
  return {
    prices: Object.fromEntries(
      live.lines.map(({ productId: id }) => [
        id,
        (isLocked(live, id) ? theirs : from(id)).prices[id] ?? theirs.prices[id]!,
      ]),
    ),
    discount: amount("discount"),
    transport: amount("transport"),
    packing: amount("packing"),
    loadingCharges: amount("loadingCharges"),
    creditDays: from("creditDays").creditDays,
    // (never past its first return)
    day: returned && day > returned ? theirs.day : day,
    vehicle: from("vehicle").vehicle,
    buyer: from("buyer").buyer,
    customerEdit: yours.customerEdit,
  };
}
