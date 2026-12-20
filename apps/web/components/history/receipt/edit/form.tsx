"use client";

import { useNavigate } from "~/lib/use-navigate";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { ReceiptProvider } from "~/providers/receipt";
import { type ReceiptForEdit, useReceiptForEdit, useSaveReceiptEdit } from "~/providers/receipt-edit";

import { EntryNote } from "../../../transaction/shared/entry-frame";
import { ReceiptEntryView } from "../../../transaction/receipt/form";
import { ReceiptEntryProvider, useReceiptEntryState } from "../../../transaction/receipt/state";
import { receiptUnchanged } from "./unchanged";

// /history/[id]/edit for a receipt, from Edit receipt on its voucher (the admin's): the receipt form itself, every
// stage borrowed, opened on the saved receipt, as a payment's edit. What it was received for, who it came from, the
// amount, where it came in and the TDS stay; their details, a loan received's terms, how each account took it in and
// its reference, the remarks and the day (within its own month) can change. Saved over it and on to Edit successful;
// discarding starts it again from the saved receipt
export function ReceiptEditForm({ id }: { id: string }) {
  const [round, setRound] = useState(0);
  return <EditLoader key={round} id={id} onDiscard={() => setRound((r) => r + 1)} />;
}

// waits for the receipt, then opens the form (cash and the banks load in the form, as a new receipt's)
function EditLoader({ id, onDiscard }: { id: string; onDiscard: () => void }) {
  const te = useTranslations("history.receipt.edit");
  const th = useTranslations("history.receipt");
  const read = useReceiptForEdit(id);
  if (read.loading)
    return (
      <EntryNote title={te("title")} loading>
        {te("loading")}
      </EntryNote>
    );
  if (read.loadFailed || !read.data)
    return (
      <EntryNote title={te("title")} failed onRetry={read.retry}>
        {te("loadFailed")}
      </EntryNote>
    );
  // one that can't be edited says why
  if (read.data.editBlockedBy) return <EntryNote title={te("title")}>{th(`editBlocked.${read.data.editBlockedBy}`)}</EntryNote>;
  return (
    <ReceiptProvider>
      <EditEntry saved={read.data} onDiscard={onDiscard} />
    </ReceiptProvider>
  );
}

// the receipt form's own state, started from the saved receipt, with the edit's save in place of a new one's
function EditEntry({ saved, onDiscard }: { saved: ReceiptForEdit; onDiscard: () => void }) {
  const te = useTranslations("history.receipt.edit");
  // (Save stays busy until the next page is on screen)
  const router = useNavigate();
  const { saveEdit, saving, saved: done } = useSaveReceiptEdit();
  const state = useReceiptEntryState({
    isAdmin: true,
    onDiscard,
    edit: {
      saved,
      saving: saving || router.navigating,
      done,
      save: async (receipt, held) => {
        // nothing changed: back to its page, nothing saved
        // (a loan received's lender's details changed here, or its amount, count as a change)
        const heldNone = held.partyEdit === null && held.lenderEdit === null && held.moved === null;
        if (heldNone && receiptUnchanged(saved, receipt)) return router.replace(`/history/${saved.transactionId}`);
        await saveEdit({ transactionId: saved.transactionId, receipt, ...held });
        router.replace(`/history/${saved.transactionId}/edit/done`);
      },
    },
  });
  return (
    <ReceiptEntryProvider value={state}>
      <ReceiptEntryView title={te("title")} />
    </ReceiptEntryProvider>
  );
}
