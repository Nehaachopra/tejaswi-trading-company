"use client";

import { useNavigate } from "~/lib/use-navigate";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { indiaDay } from "~/components/account/balance";
import { ContraProvider } from "~/providers/contra";
import { type ContraForEdit, type EditableContraKind, useContraForEdit, useSaveContraEdit } from "~/providers/contra-edit";

import { ContraEntryView } from "../../../transaction/contra/form";
import { ContraEntryProvider, useContraEntryState } from "../../../transaction/contra/state";
import { EntryNote } from "../../../transaction/shared/entry-frame";

// /history/[id]/edit for a deposit, a withdrawal or an interbank transfer, from Edit on its voucher (the admin's): its own form, both
// stages borrowed (Amount, then Details), opened on the saved one. The amount and the account can change (the Amount
// card's Next asks first, showing what changes); the reference, remarks and the day (within its own month) too. Nothing
// changed: Save
// goes back to its page. Discarding starts it again from the saved one
export function ContraEditForm({ kind, id }: { kind: EditableContraKind; id: string }) {
  const [round, setRound] = useState(0);
  return <EditLoader key={round} kind={kind} id={id} onDiscard={() => setRound((r) => r + 1)} />;
}

// waits for it, then opens the form (cash and the banks load in the form, as a new one's)
function EditLoader({ kind, id, onDiscard }: { kind: EditableContraKind; id: string; onDiscard: () => void }) {
  const te = useTranslations("history.contra.edit");
  const read = useContraForEdit(kind, id);
  if (read.loading)
    return (
      <EntryNote title={te(`title.${kind}`)} loading>
        {te("loading")}
      </EntryNote>
    );
  if (read.loadFailed || !read.data)
    return (
      <EntryNote title={te(`title.${kind}`)} failed onRetry={read.retry}>
        {te("loadFailed")}
      </EntryNote>
    );
  // a cancelled one can't be edited, and says so
  if (read.data.editBlockedBy) return <EntryNote title={te(`title.${kind}`)}>{te("cancelled")}</EntryNote>;
  return (
    <ContraProvider kind={kind}>
      <EditEntry kind={kind} saved={read.data} onDiscard={onDiscard} />
    </ContraProvider>
  );
}

// a blank box and nothing typed are the same
const text = (v: string | null | undefined) => (v ?? "").trim();

// the form's own state, started from the saved one, with the edit's save in place of a new one's
function EditEntry({ kind, saved, onDiscard }: { kind: EditableContraKind; saved: ContraForEdit; onDiscard: () => void }) {
  const te = useTranslations("history.contra.edit");
  // (Save stays busy until the next page is on screen)
  const router = useNavigate();
  const { saveEdit, saving, saved: done } = useSaveContraEdit(kind);
  const state = useContraEntryState({
    kind,
    isAdmin: true,
    onDiscard,
    edit: {
      saved,
      saving: saving || router.navigating,
      done,
      save: async (contra) => {
        // nothing changed: back to its page, nothing saved
        const same =
          indiaDay(contra.dateTime) === indiaDay(saved.dateTime) &&
          Math.round(contra.amount * 100) === Math.round(saved.amount * 100) &&
          contra.bankDetailsId === saved.bankDetailsId &&
          contra.toBankDetailsId === saved.toBankDetailsId &&
          text(contra.referenceNumber) === text(saved.referenceNumber) &&
          text(contra.remarks) === text(saved.remarks);
        if (same) return router.replace(`/history/${saved.transactionId}`);
        const { bankDetailsId, toBankDetailsId, ...common } = contra;
        await saveEdit(
          kind === "transfer"
            ? { transactionId: saved.transactionId, transfer: { ...common, fromBankDetailsId: bankDetailsId, toBankDetailsId: toBankDetailsId! } }
            : { transactionId: saved.transactionId, contra: { ...common, bankDetailsId } },
        );
        router.replace(`/history/${saved.transactionId}/edit/done`);
      },
    },
  });
  return (
    <ContraEntryProvider value={state}>
      <ContraEntryView title={te(`title.${kind}`)} />
    </ContraEntryProvider>
  );
}
