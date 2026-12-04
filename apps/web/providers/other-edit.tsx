"use client";

import type { RouterInputs, RouterOutputs } from "@repo/trpc/client";
import { trpc } from "~/trpc/client";

type EditOtherIn = RouterInputs["transactions"]["other"]["edit"];
export type OtherForEdit = RouterOutputs["transactions"]["other"]["forEdit"];

// an Others entry being edited (the admin's): it as it was saved, each side with the loan it made or settled
export function useOtherForEdit(transactionId: string) {
  const read = trpc.transactions.other.forEdit.useQuery({ transactionId });
  return {
    data: read.data ?? null,
    loading: read.isPending,
    loadFailed: read.isError,
    retry: () => void read.refetch(),
  };
}

// saving an edit (never tried again by itself); then what it changed is asked again: balances, dues and History
export function useSaveOtherEdit() {
  const utils = trpc.useUtils();
  const edit = trpc.transactions.other.edit.useMutation();
  return {
    saveEdit: async (input: EditOtherIn) => {
      const saved = await edit.mutateAsync(input);
      void utils.accounts.invalidate();
      void utils.transactions.invalidate();
      return saved;
    },
    saving: edit.isPending,
    saved: edit.isSuccess,
  };
}
