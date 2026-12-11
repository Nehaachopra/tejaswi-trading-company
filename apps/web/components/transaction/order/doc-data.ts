"use client";

import type { RouterOutputs } from "@repo/trpc/client";
import {
  usePurchaseOrderDocument,
  usePurchaseOrderOriginal,
  usePurchaseOrderShareKey,
  useSaleOrderDocument, useSaleOrderOriginal,
  useSaleOrderShareKey,
  useSaveCustomerPhone,
  useSaveSupplierPhone,
  useSharedPurchaseOrder,
  useSharedSaleOrder,
} from "~/providers/purchase-order";

export type OrderKind = "purchase" | "sale";

type PurchaseDoc = RouterOutputs["orders"]["purchase"]["document"];
type SaleDoc = RouterOutputs["orders"]["sale"]["document"];

// an order as its document and saved page show it, the same for a purchase and a sale: the order's own figures, who it's
// to (the supplier, or the customer: a party, or a name kept on the order) and our details on top
export type OrderDoc = {
  kind: OrderKind;
  order: Pick<
    PurchaseDoc["order"],
    | "id"
    | "orderId"
    | "orderDate"
    | "expectedDeliveryDate"
    | "remarks"
    | "orderedByName"
    | "orderDiscount"
    | "subtotal"
    | "edits"
    | "itemCount"
    | "status"
    | "deliveries"
    | "createdAt"
    | "cancelledAt"
    | "cancelledByName"
  > & {
    // each item, with how many have moved (arrived on a purchase order, gone out on a sale order), and on a sale order
    // how many it holds back from stock (null on a purchase order)
    lines: (Omit<SaleDoc["order"]["lines"][number], "delivered" | "held"> & { moved: number; held: number | null })[];
    // the GST on it, in all
    gstAmount: number;
    // none on a sale order with an item not priced: only its items are shown
    totalAmount: number | null;
  };
  toName: string;
  // the party it's with; null for a sale's customer kept by name on the order
  partyId: string | null;
  company: PurchaseDoc["company"];
  to: PurchaseDoc["supplier"];
};

const fromPurchase = (d: PurchaseDoc): OrderDoc => ({
  kind: "purchase",
  order: { ...d.order, gstAmount: d.order.gst.total, lines: d.order.lines.map(({ received, ...l }) => ({ ...l, moved: received, held: null })) },
  toName: d.order.party.name,
  partyId: d.order.party.id,
  company: d.company,
  to: d.supplier,
});
const fromSale = (d: SaleDoc): OrderDoc => ({
  kind: "sale",
  order: { ...d.order, lines: d.order.lines.map(({ delivered, ...l }) => ({ ...l, moved: delivered })) },
  toName: d.order.customer.name,
  partyId: d.order.customer.partyId,
  company: d.company,
  to: d.customer,
});

// the order's document: ours (with a share key, the other side's copy from a shared link); only the kind asked is fetched
// `original`: the order as first placed (its edits undone)
export function useOrderDoc(kind: OrderKind, id: string, shareKey?: string, original = false) {
  const shared = shareKey !== undefined;
  const purchaseNow = usePurchaseOrderDocument(id, kind === "purchase" && !shared && !original);
  const purchaseFirst = usePurchaseOrderOriginal(id, kind === "purchase" && !shared && original);
  const purchaseOwn = original ? purchaseFirst : purchaseNow;
  const purchaseTheirs = useSharedPurchaseOrder(id, shareKey ?? "", kind === "purchase" && shared);
  const saleNow = useSaleOrderDocument(id, kind === "sale" && !shared && !original);
  const saleFirst = useSaleOrderOriginal(id, kind === "sale" && !shared && original);
  const saleOwn = original ? saleFirst : saleNow;
  const saleTheirs = useSharedSaleOrder(id, shareKey ?? "", kind === "sale" && shared);
  const q = kind === "purchase" ? (shared ? purchaseTheirs : purchaseOwn) : shared ? saleTheirs : saleOwn;
  const doc = q.doc ? (kind === "purchase" ? fromPurchase(q.doc as PurchaseDoc) : fromSale(q.doc as SaleDoc)) : undefined;
  return { doc, loading: q.loading, loadFailed: q.loadFailed };
}

// the key for the order's link sent on WhatsApp (ours only)
export function useOrderShareKey(kind: OrderKind, id: string, enabled = true) {
  const purchase = usePurchaseOrderShareKey(id, enabled && kind === "purchase");
  const sale = useSaleOrderShareKey(id, enabled && kind === "sale");
  return kind === "purchase" ? purchase : sale;
}

// the other side's WhatsApp number typed when sharing, kept on them (or on the order, for a name)
export function useSaveOrderPhone(kind: OrderKind, id: string) {
  const purchase = useSaveSupplierPhone(id);
  const sale = useSaveCustomerPhone(id);
  return kind === "purchase" ? purchase : sale;
}

// where each kind's pages live
export const orderPath = (kind: OrderKind, id: string) => (kind === "purchase" ? `/transaction/order/${id}` : `/transaction/order/sale/${id}`);
export const sharedOrderPath = (kind: OrderKind, id: string) => (kind === "purchase" ? `/voucher/order/${id}` : `/voucher/sale-order/${id}`);
