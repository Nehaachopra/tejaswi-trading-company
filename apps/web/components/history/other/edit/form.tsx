"use client";

import { useNavigate } from "~/lib/use-navigate";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { useOther, OtherProvider } from "~/providers/other";
import { type OtherForEdit, useOtherForEdit, useSaveOtherEdit } from "~/providers/other-edit";

import { EntryNote } from "../../../transaction/shared/entry-frame";
import { EditingProvider } from "../../../transaction/other/editing";
import { OtherEntryView } from "../../../transaction/other/form";
import { OtherEntryProvider, useOtherEntryState } from "../../../transaction/other/state";

// /history/[id]/edit for an Others entry (a journal entry, an old due or a bad debt), from Edit on its voucher (the
// admin's): the Others form's own cards (Debit, Credit, Amount, Details), opened on the saved one. Debit and credit stay
// the ledgers they were (a plain one renamed by its Edit, no Change); the amount's Next asks before it changes. Nothing
// changed: Save goes back to its page. Discarding starts it again from the saved one
export function OtherEditForm({ id }: { id: string }) {
  const [round, setRound] = useState(0);
  return (
    <OtherProvider>
      <EditLoader key={round} id={id} onDiscard={() => setRound((r) => r + 1)} />
    </OtherProvider>
  );
}

// waits for it and the ledgers, then opens the form
function EditLoader({ id, onDiscard }: { id: string; onDiscard: () => void }) {
  const te = useTranslations("transactions.other.edit");
  const read = useOtherForEdit(id);
  const { loading, loadFailed, retryLoad } = useOther();
  if (read.loading || loading)
    return (
      <EntryNote title={te("title")} loading>
        {te("loading")}
      </EntryNote>
    );
  if (read.loadFailed || loadFailed || !read.data)
    return (
      <EntryNote
        title={te("title")}
        failed
        onRetry={() => {
          read.retry();
          retryLoad();
        }}
      >
        {te("loadFailed")}
      </EntryNote>
    );
  // a cancelled one can't be edited, and says so
  if (read.data.editBlockedBy) return <EntryNote title={te("title")}>{te("cancelled")}</EntryNote>;
  return (
    <EditingProvider value={id}>
      <EditEntry saved={read.data} onDiscard={onDiscard} />
    </EditingProvider>
  );
}

// a blank box and nothing typed are the same
const text = (v: string | null | undefined) => (v ?? "").trim();

// the form's own state, started from the saved one, with the edit's save in place of a new one's
function EditEntry({ saved, onDiscard }: { saved: OtherForEdit; onDiscard: () => void }) {
  const te = useTranslations("transactions.other.edit");
  // (Save stays busy until the next page is on screen)
  const router = useNavigate();
  const { saveEdit, saving, saved: done } = useSaveOtherEdit();
  const [opened, setOpened] = useState<string | null>(null);
  const state = useOtherEntryState({
    onDiscard,
    edit: {
      saved,
      saving: saving || router.navigating,
      done,
      save: async (other, rename) => {
        // nothing changed (no rename either): back to its page, nothing saved
        const same = JSON.stringify({ ...other, saveKey: null, remarks: text(other.remarks) }) === opened && !rename.debit && !rename.credit;
        if (same) return router.replace(`/history/${saved.transactionId}`);
        await saveEdit({ transactionId: saved.transactionId, other, rename });
        router.replace(`/history/${saved.transactionId}/edit/done`);
      },
    },
  });
  // how it opened, as the save would send it: nothing changed since is no edit
  if (opened === null) {
    const first = state.inputOf();
    setOpened(JSON.stringify({ ...first, saveKey: null, remarks: text(first.remarks) }));
  }
  return (
    <OtherEntryProvider value={state}>
      <OtherEntryView title={te("title")} />
    </OtherEntryProvider>
  );
}
