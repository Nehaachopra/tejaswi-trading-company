"use client";

import type { RouterInputs, RouterOutputs } from "@repo/trpc/client";
import { trpc } from "~/trpc/client";

type CreateIn = RouterInputs["transactions"]["saleReturn"]["create"];
type ExchangeIn = RouterInputs["transactions"]["saleReturn"]["exchange"];
export type SaleForReturn = RouterOutputs["transactions"]["saleReturn"]["forReturn"];
export type CreditNote = RouterOutputs["transactions"]["saleReturn"]["creditNote"];

// what a save changes: stock, balances, dues, History and the sale itself
function useAfterSave() {
  const utils = trpc.useUtils();
  return () => {
    void utils.inventory.invalidate();
    void utils.accounts.invalidate();
    void utils.transactions.invalidate();
    void utils.orders.invalidate();
  };
}

// a sale as the return form (and its Return button) needs it: each item with what can still come back, the customer and
// what they owe, the last day a return can be made, and why it can't take one. Only while `enabled` (the admin's)
export function useSaleForReturn(transactionId: string, enabled = true) {
  const q = trpc.transactions.saleReturn.forReturn.useQuery({ transactionId }, { enabled });
  // the customer's ledger, as the Customer card shows it (Edit changes their details)
  const partyId = q.data?.customer?.partyId ?? null;
  const ledger = trpc.accounts.ledger.pickable.useQuery({ purpose: "receipt", receiptKind: "customer", partyId }, { enabled: enabled && !!partyId });
  const reads = [q, ...(partyId ? [ledger] : [])];
  return {
    sale: q.data,
    ledger: partyId ? (ledger.data?.[0] ?? null) : null,
    loading: enabled && reads.some((r) => r.isPending),
    loadFailed: reads.some((r) => r.isError),
    retry: () => reads.forEach((r) => r.isError && void r.refetch()),
  };
}

// what the return form reads besides the sale: the products (names, photos), what each godown holds, and what cash
// and each bank account hold (to pay back from). `withUpi`: our accounts' UPI IDs too (a purchase return, whose money
// comes in: the QR code for the supplier to pay into)
export function useReturnSources(withUpi = false) {
  const products = trpc.inventory.product.list.useQuery({ includeInactive: true });
  const stock = trpc.inventory.stock.byGodown.useQuery();
  const money = trpc.transactions.payment.sources.useQuery();
  const banks = trpc.accounts.bank.pickable.useQuery(undefined, { enabled: withUpi });
  const reads = withUpi ? [products, stock, money, banks] : [products, stock, money];
  return {
    products: products.data ?? [],
    stock: stock.data ?? [],
    money: money.data,
    banks: banks.data ?? [],
    loading: reads.some((r) => r.isPending),
    loadFailed: reads.some((r) => r.isError),
    retry: () => reads.forEach((r) => r.isError && void r.refetch()),
  };
}

// saving a refund, or an exchange (the return and its new sale together); then what they changed is asked again
export function useSaveReturn() {
  const after = useAfterSave();
  const create = trpc.transactions.saleReturn.create.useMutation();
  const exchange = trpc.transactions.saleReturn.exchange.useMutation();
  return {
    saveRefund: async (input: CreateIn) => {
      const r = await create.mutateAsync(input);
      after();
      return r;
    },
    saveExchange: async (input: ExchangeIn) => {
      const r = await exchange.mutateAsync(input);
      after();
      return r;
    },
    saving: create.isPending || exchange.isPending,
    saved: create.isSuccess || exchange.isSuccess,
  };
}

// a return as its credit note (its success page reads the same)
export function useCreditNote(transactionId: string, shareKey?: string) {
  const shared = shareKey !== undefined;
  const own = trpc.transactions.saleReturn.creditNote.useQuery({ transactionId }, { enabled: !shared });
  const theirs = trpc.transactions.saleReturn.shared.useQuery({ transactionId, key: shareKey ?? "" }, { enabled: shared, retry: false });
  const q = shared ? theirs : own;
  return { note: q.data, loading: q.isPending, loadFailed: q.isError };
}

// the key for the credit note's link, sent to the customer on WhatsApp (undefined until it comes)
export function useCreditNoteShareKey(transactionId: string, enabled = true) {
  const q = trpc.transactions.saleReturn.shareKey.useQuery({ transactionId }, { enabled });
  return { key: q.data?.key };
}

// a return's items replaced later, still to go out (the Send replacement form)
export function usePendingSaleReplacement(transactionId: string) {
  const q = trpc.transactions.saleReturn.pending.useQuery({ transactionId });
  // the customer's ledger, as the Customer card shows it (Edit changes their details)
  const partyId = q.data?.partyId ?? null;
  const ledger = trpc.accounts.ledger.pickable.useQuery({ purpose: "receipt", receiptKind: "customer", partyId }, { enabled: !!partyId });
  const reads = [q, ...(partyId ? [ledger] : [])];
  return {
    pending: q.data,
    ledger: partyId ? (ledger.data?.[0] ?? null) : null,
    loading: reads.some((r) => r.isPending),
    loadFailed: reads.some((r) => r.isError),
    retry: () => reads.forEach((r) => r.isError && void r.refetch()),
  };
}

// replaced packs sent out later (a sale); then stock and History are asked again
export function useSendReplacement() {
  const utils = trpc.useUtils();
  const m = trpc.transactions.saleReturn.send.useMutation({
    onSuccess: () => {
      void utils.inventory.invalidate();
      void utils.transactions.invalidate();
    },
  });
  return { send: m.mutateAsync, saving: m.isPending };
}
