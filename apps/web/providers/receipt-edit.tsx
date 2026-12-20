"use client";

import type { RouterInputs, RouterOutputs } from "@repo/trpc/client";
import { trpc } from "~/trpc/client";

type EditReceiptIn = RouterInputs["transactions"]["receipt"]["edit"];
export type ReceiptForEdit = RouterOutputs["transactions"]["receipt"]["forEdit"];

// a receipt being edited (the admin's): the receipt as it was saved, what it put in and on whom
export function useReceiptForEdit(transactionId: string) {
  const read = trpc.transactions.receipt.forEdit.useQuery({ transactionId });
  return {
    data: read.data ?? null,
    loading: read.isPending,
    loadFailed: read.isError,
    retry: () => void read.refetch(),
    // read again (someone else saved an edit meanwhile): the receipt as it is now, or null when that failed
    reload: async () => {
      const now = await read.refetch();
      return now.isError ? null : (now.data ?? null);
    },
  };
}

// saving an edit (never tried again by itself); then what it changed is asked again: balances, dues and History
export function useSaveReceiptEdit() {
  const utils = trpc.useUtils();
  const edit = trpc.transactions.receipt.edit.useMutation();
  return {
    saveEdit: async (input: EditReceiptIn) => {
      const saved = await edit.mutateAsync(input);
      void utils.accounts.invalidate();
      void utils.transactions.invalidate();
      return saved;
    },
    saving: edit.isPending,
    saved: edit.isSuccess,
  };
}
