"use client";

import type { RouterInputs, RouterOutputs } from "@repo/trpc/client";
import { trpc } from "~/trpc/client";

type EditDrawingIn = RouterInputs["transactions"]["drawing"]["edit"];
export type DrawingForEdit = RouterOutputs["transactions"]["drawing"]["forEdit"];

// a drawing being edited (the admin's): it as it was saved
export function useDrawingForEdit(transactionId: string) {
  const read = trpc.transactions.drawing.forEdit.useQuery({ transactionId });
  return {
    data: read.data ?? null,
    loading: read.isPending,
    loadFailed: read.isError,
    retry: () => void read.refetch(),
  };
}

// saving an edit (never tried again by itself); then what it changed is asked again: stock, balances and History
export function useSaveDrawingEdit() {
  const utils = trpc.useUtils();
  const edit = trpc.transactions.drawing.edit.useMutation();
  return {
    saveEdit: async (input: EditDrawingIn) => {
      const saved = await edit.mutateAsync(input);
      void utils.inventory.invalidate();
      void utils.accounts.invalidate();
      void utils.transactions.invalidate();
      return saved;
    },
    saving: edit.isPending,
    saved: edit.isSuccess,
  };
}
