"use client";

import type { BankMode, UpiApp } from "@repo/trpc/client";
import { useCallback, useState } from "react";

type Bank = { id: string; upiIds: string[]; accountHolderName?: string | null };

// UPI IDs the admin typed in the + Source popup for our accounts that had none (a sale, its edit, a purchase return):
// kept on the form, each account's QR made from its own, and sent with the save to be added to the account
export function useNewUpis(banks: Bank[] | undefined, isAdmin: boolean) {
  const [newUpis, setNewUpis] = useState<Record<string, { upiId: string; provider: UpiApp }>>({});
  // an account's UPI IDs for its QR: the ones saved on it, or the one typed here
  const upiIdsOf = (id: string) => {
    const saved = banks?.find((b) => b.id === id)?.upiIds ?? [];
    return saved.length > 0 ? saved : newUpis[id] ? [newUpis[id].upiId] : [];
  };
  // a source put in: a newly typed ID kept; any other way than UPI lets it go; by UPI with none typed, the one kept stays
  function putNewUpi(id: string, mode: BankMode | null, typed: { upiId: string; provider: UpiApp } | null | undefined) {
    setNewUpis((all) => {
      if (typed) return { ...all, [id]: typed };
      if (mode === "upi") return all;
      const rest = { ...all };
      delete rest[id];
      return rest;
    });
  }
  // what the save sends: one per account still taking money by UPI
  const bankUpiIdsFor = (parts: { bankDetailsId: string; mode: BankMode | null; amount: number }[]) =>
    parts
      .filter((p) => p.mode === "upi" && p.amount > 0 && newUpis[p.bankDetailsId])
      .map((p) => ({ bankDetailsId: p.bankDetailsId, ...newUpis[p.bankDetailsId]! }));
  // the popup's part: the admin types one; another account's is refused; the holder's name for the QR
  const newUpiApi = {
    can: isAdmin,
    taken: (accountId: string, upiId: string) =>
      (banks ?? []).some((b) => b.id !== accountId && b.upiIds.includes(upiId)) ||
      Object.entries(newUpis).some(([id, u]) => id !== accountId && u.upiId === upiId),
    payee: (accountId: string) => banks?.find((b) => b.id === accountId)?.accountHolderName ?? "",
  };
  const clearNewUpis = useCallback(() => setNewUpis({}), []);
  return { upiIdsOf, putNewUpi, clearNewUpis, bankUpiIdsFor, newUpiApi };
}
