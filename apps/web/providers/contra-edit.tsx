"use client";

import type { RouterInputs, RouterOutputs } from "@repo/trpc/client";
import { trpc } from "~/trpc/client";

type EditContraIn = RouterInputs["transactions"]["deposit"]["edit"];
export type ContraForEdit = RouterOutputs["transactions"]["deposit"]["forEdit"];
export type EditableContraKind = "deposit" | "withdrawal";

// a deposit or withdrawal being edited (the admin's): it as it was saved
export function useContraForEdit(kind: EditableContraKind, transactionId: string) {
  const deposit = trpc.transactions.deposit.forEdit.useQuery({ transactionId }, { enabled: kind === "deposit" });
  const withdrawal = trpc.transactions.withdrawal.forEdit.useQuery({ transactionId }, { enabled: kind === "withdrawal" });
  const read = kind === "deposit" ? deposit : withdrawal;
  return {
    data: read.data ?? null,
    loading: read.isPending,
    loadFailed: read.isError,
    retry: () => void read.refetch(),
  };
}

// saving an edit (never tried again by itself); then what it changed is asked again: balances and History
export function useSaveContraEdit(kind: EditableContraKind) {
  const utils = trpc.useUtils();
  const deposit = trpc.transactions.deposit.edit.useMutation();
  const withdrawal = trpc.transactions.withdrawal.edit.useMutation();
  const edit = kind === "deposit" ? deposit : withdrawal;
  return {
    saveEdit: async (input: EditContraIn) => {
      const saved = await edit.mutateAsync(input);
      void utils.accounts.invalidate();
      void utils.transactions.invalidate();
      return saved;
    },
    saving: edit.isPending,
    saved: edit.isSuccess,
  };
}
