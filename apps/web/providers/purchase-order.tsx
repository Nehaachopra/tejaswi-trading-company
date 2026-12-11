"use client";

import { createContext, useContext } from "react";

import type { RouterInputs } from "@repo/trpc/client";
import { trpc } from "~/trpc/client";

type CreateIn = RouterInputs["orders"]["purchase"]["create"];
type CreateSaleIn = RouterInputs["orders"]["sale"]["create"];
type UpdateIn = RouterInputs["orders"]["purchase"]["update"];
type UpdateSaleIn = RouterInputs["orders"]["sale"]["update"];

// what the new-order form needs from the server before anything is typed: the active products (as the products page
// shows them), their categories, the suppliers, and the save. Made once for the page; the form reads it with
// usePurchaseOrderData(). Every read is tried again by itself before it counts as failed; the save never is
function usePurchaseOrderDataState({ isAdmin, lastPrices: withLastPrices = false }: { isAdmin: boolean; lastPrices?: boolean }) {
  const utils = trpc.useUtils();
  const products = trpc.inventory.product.list.useQuery({ includeInactive: false });
  // a purchase order's: what one pack of each product last came in at, with GST (its rows' Current)
  const lastPrices = trpc.orders.purchase.lastPrices.useQuery(undefined, { enabled: withLastPrices });
  const categories = trpc.inventory.category.list.useQuery({ includeInactive: false });
  // the suppliers are the admin's (staff take sale orders only)
  const suppliers = trpc.accounts.party.list.useQuery({ type: "supplier" }, { enabled: isAdmin });
  const create = trpc.orders.purchase.create.useMutation();
  const createSale = trpc.orders.sale.create.useMutation();
  const update = trpc.orders.purchase.update.useMutation();
  const updateSale = trpc.orders.sale.update.useMutation();

  // saves it, then the saved order is put in hand for its own page and the list is asked again
  async function saveOrder(input: CreateIn) {
    const order = await create.mutateAsync(input);
    utils.orders.purchase.get.setData({ id: order.id }, order);
    void utils.orders.purchase.list.invalidate();
    // (a product added on a row was made with it)
    void utils.inventory.product.list.invalidate();
    return order;
  }

  // a sale order: saved, then put in hand for its own page; the list and the products are asked again (what's free
  // has changed)
  async function saveSaleOrder(input: CreateSaleIn) {
    const order = await createSale.mutateAsync(input);
    utils.orders.sale.get.setData({ id: order.id }, order);
    void utils.orders.sale.list.invalidate();
    void utils.inventory.product.list.invalidate();
    return order;
  }

  // an order changed: its page, the lists and the products (a sale's held stock moved; a product added on a purchase
  // order's row was made) are read again
  async function updateOrder(input: UpdateIn) {
    const order = await update.mutateAsync(input);
    utils.orders.purchase.get.setData({ id: order.id }, order);
    void utils.orders.purchase.document.invalidate({ id: order.id });
    void utils.orders.purchase.original.invalidate({ id: order.id });
    void utils.orders.purchase.list.invalidate();
    void utils.inventory.product.list.invalidate();
    return order;
  }

  async function updateSaleOrder(input: UpdateSaleIn) {
    const order = await updateSale.mutateAsync(input);
    utils.orders.sale.get.setData({ id: order.id }, order);
    void utils.orders.sale.document.invalidate({ id: order.id });
    void utils.orders.sale.list.invalidate();
    void utils.inventory.product.list.invalidate();
    return order;
  }

  return {
    products: products.data,
    lastPrices: lastPrices.data,
    categories: categories.data,
    // only active suppliers can be ordered from
    suppliers: suppliers.data?.filter((p) => p.isActive),
    loading: products.isPending || categories.isPending || (isAdmin && suppliers.isPending) || (withLastPrices && lastPrices.isPending),
    loadFailed: products.isError || categories.isError || suppliers.isError || lastPrices.isError,
    retryLoad: () => {
      if (lastPrices.isError) void lastPrices.refetch();
      if (products.isError) void products.refetch();
      if (categories.isError) void categories.refetch();
      if (suppliers.isError) void suppliers.refetch();
    },
    saveOrder,
    saveSaleOrder,
    updateOrder,
    updateSaleOrder,
    saving: create.isPending || createSale.isPending || update.isPending || updateSale.isPending,
    saved: create.isSuccess || createSale.isSuccess || update.isSuccess || updateSale.isSuccess,
  };
}

const PurchaseOrderDataContext = createContext<ReturnType<typeof usePurchaseOrderDataState> | null>(null);

// `lastPrices`: a purchase order's form, which shows what each product last came in at
export function PurchaseOrderDataProvider({ isAdmin, lastPrices = false, children }: { isAdmin: boolean; lastPrices?: boolean; children: React.ReactNode }) {
  const value = usePurchaseOrderDataState({ isAdmin, lastPrices });
  return <PurchaseOrderDataContext.Provider value={value}>{children}</PurchaseOrderDataContext.Provider>;
}

export function usePurchaseOrderData() {
  const value = useContext(PurchaseOrderDataContext);
  if (!value) throw new Error("usePurchaseOrderData is used outside PurchaseOrderDataProvider");
  return value;
}


// one order as a document (headed with our details, with the supplier's address and phone), and the key for its link
// sent to the supplier on WhatsApp; the admin's
export function usePurchaseOrderDocument(id: string, enabled = true) {
  const q = trpc.orders.purchase.document.useQuery({ id }, { enabled });
  return { doc: q.data, loading: q.isPending, loadFailed: q.isError };
}

// the order as first placed (its edits undone): History's Original
export function usePurchaseOrderOriginal(id: string, enabled = true) {
  const q = trpc.orders.purchase.original.useQuery({ id }, { enabled });
  return { doc: q.data, loading: q.isPending, loadFailed: q.isError };
}

export function usePurchaseOrderShareKey(id: string, enabled = true) {
  const q = trpc.orders.purchase.shareKey.useQuery({ id }, { enabled });
  return { key: q.data?.key };
}

// the supplier's WhatsApp number typed when sharing, kept on the supplier (if they have none); the order's document
// is read again so it shows
export function useSaveSupplierPhone(id: string) {
  const utils = trpc.useUtils();
  const m = trpc.orders.purchase.saveSupplierPhone.useMutation({ onSuccess: () => void utils.orders.purchase.document.invalidate({ id }) });
  return { savePhone: (phone: string) => m.mutateAsync({ id, phone }) };
}

// the order from a shared link, for the supplier: no login, only with the key from that link
export function useSharedPurchaseOrder(id: string, key: string, enabled = true) {
  const q = trpc.orders.purchase.shared.useQuery({ id, key }, { enabled, retry: false });
  return { doc: q.data, loading: q.isPending, loadFailed: q.isError };
}

// a sale order as a document, the key for its link, the customer's number kept when sharing, and the customer's copy
// from a shared link; admin and staff
export function useSaleOrderDocument(id: string, enabled = true) {
  const q = trpc.orders.sale.document.useQuery({ id }, { enabled });
  return { doc: q.data, loading: q.isPending, loadFailed: q.isError };
}

// the sale order as first placed (its edits undone), as a document
export function useSaleOrderOriginal(id: string, enabled = true) {
  const q = trpc.orders.sale.original.useQuery({ id }, { enabled });
  return { doc: q.data, loading: q.isPending, loadFailed: q.isError };
}

export function useSaleOrderShareKey(id: string, enabled = true) {
  const q = trpc.orders.sale.shareKey.useQuery({ id }, { enabled });
  return { key: q.data?.key };
}

export function useSaveCustomerPhone(id: string) {
  const utils = trpc.useUtils();
  const m = trpc.orders.sale.saveCustomerPhone.useMutation({ onSuccess: () => void utils.orders.sale.document.invalidate({ id }) });
  return { savePhone: (phone: string) => m.mutateAsync({ id, phone }) };
}

export function useSharedSaleOrder(id: string, key: string, enabled = true) {
  const q = trpc.orders.sale.shared.useQuery({ id, key }, { enabled, retry: false });
  return { doc: q.data, loading: q.isPending, loadFailed: q.isError };
}
