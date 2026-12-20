"use client";

import { useNavigate } from "~/lib/use-navigate";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { indiaDay } from "~/components/account/balance";
import { dayInWords } from "~/components/ui/date-input";
import { rupees } from "~/lib/format";

import { ReceiptProvider } from "~/providers/receipt";
import { type ReceiptForEdit, useReceiptForEdit, useSaveReceiptEdit } from "~/providers/receipt-edit";

import { EntryNote } from "../../../transaction/shared/entry-frame";
import { ReceiptEntryView } from "../../../transaction/receipt/form";
import { ReceiptEntryProvider, type ReceiptTyped, useReceiptEntryState } from "../../../transaction/receipt/state";
import { editMovedBy, editorOf, type MovedField, useEditMoved } from "../../../transaction/shared/edit-moved";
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

// waits for the receipt, then opens the form (cash and the banks load in the form, as a new receipt's). The receipt is
// copied once as it opens: a later read (someone else's edit) never changes the form under the hands; Save then finds
// it, asks which changes stay, and the form opens again on the receipt as it is now
type Opened = { saved: ReceiptForEdit; typed?: ReceiptTyped; round: number };
function EditLoader({ id, onDiscard }: { id: string; onDiscard: () => void }) {
  const te = useTranslations("history.receipt.edit");
  const th = useTranslations("history.receipt");
  const read = useReceiptForEdit(id);
  const [opened, setOpened] = useState<Opened | null>(null);
  if (!opened && read.data) setOpened({ saved: read.data, round: 0 });
  if (!opened && read.loading)
    return (
      <EntryNote title={te("title")} loading>
        {te("loading")}
      </EntryNote>
    );
  if (!opened)
    return (
      <EntryNote title={te("title")} failed onRetry={read.retry}>
        {te("loadFailed")}
      </EntryNote>
    );
  // one that can't be edited says why
  if (opened.saved.editBlockedBy) return <EntryNote title={te("title")}>{th(`editBlocked.${opened.saved.editBlockedBy}`)}</EntryNote>;
  return (
    <ReceiptProvider>
      <EditEntry
        key={opened.round}
        saved={opened.saved}
        typed={opened.typed}
        onDiscard={onDiscard}
        reload={read.reload}
        onReopen={(now, typed) => setOpened({ saved: now, typed, round: opened.round + 1 })}
      />
    </ReceiptProvider>
  );
}

// the receipt form's own state, started from the saved receipt, with the edit's save in place of a new one's
function EditEntry({
  saved,
  typed,
  onDiscard,
  reload,
  onReopen,
}: {
  saved: ReceiptForEdit;
  typed?: ReceiptTyped;
  onDiscard: () => void;
  reload: () => Promise<ReceiptForEdit | null>;
  onReopen: (now: ReceiptForEdit, typed: ReceiptTyped) => void;
}) {
  const te = useTranslations("history.receipt.edit");
  const th = useTranslations("history.timeline.fields");
  const tr = useTranslations("transactions.sale");
  // (Save stays busy until the next page is on screen)
  const router = useNavigate();
  const locale = useLocale();
  const { saveEdit, saving, saved: done } = useSaveReceiptEdit();
  const editMoved = useEditMoved();
  const loanTaken = saved.receivedFor === "loanTaken";

  // someone else saved an edit meanwhile: each field as this form opened it, as saved now and as typed here; what
  // stays is asked, then the form opens again on the receipt as it is now with those
  async function askMoved(yours: Required<ReceiptTyped>) {
    const now = await reload();
    // (not read again: said as any save that couldn't reach the server)
    if (!now) throw new Error("reload failed");
    const asDay = (v: string) => (v ? dayInWords(v, locale) : "");
    const fields: MovedField[] = [
      { key: "day", label: th("date"), was: indiaDay(saved.dateTime), theirs: indiaDay(now.dateTime), yours: yours.day, show: asDay },
      // (a loan received: its amount, typed here)
      ...(loanTaken
        ? [{ key: "amount", label: tr("wantToReceive"), was: String(saved.amount), theirs: String(now.amount), yours: yours.amount || String(saved.amount), show: (v: string) => rupees(Number(v) || 0) }]
        : []),
      { key: "cashRef", label: th("cashReference"), was: saved.cashReferenceNumber ?? "", theirs: now.cashReferenceNumber ?? "", yours: yours.cashRef, show: (v: string) => v },
      { key: "remarks", label: th("remarks"), was: saved.remarks ?? "", theirs: now.remarks ?? "", yours: yours.remarks, show: (v: string) => v },
    ];
    editMoved.ask({
      kind: "receipt",
      who: editorOf(saved.lastEdit, now.lastEdit),
      fields,
      // what stays typed: each field's side; theirs is simply what's saved now
      done: (side) =>
        onReopen(now, {
          ...(side("day") === "yours" ? { day: yours.day } : {}),
          ...(loanTaken && side("amount") === "yours" && yours.amount ? { amount: yours.amount } : {}),
          ...(side("cashRef") === "yours" ? { cashRef: yours.cashRef } : {}),
          ...(side("remarks") === "yours" ? { remarks: yours.remarks } : {}),
        }),
    });
  }

  const state = useReceiptEntryState({
    isAdmin: true,
    onDiscard,
    edit: {
      saved,
      typed,
      saving: saving || router.navigating,
      done,
      save: async (receipt, held) => {
        // nothing changed: back to its page, nothing saved
        // (a loan received's lender's details changed here, or its amount, count as a change)
        const heldNone = held.partyEdit === null && held.lenderEdit === null && held.moved === null;
        if (heldNone && receiptUnchanged(saved, receipt)) return router.replace(`/history/${saved.transactionId}`);
        try {
          await saveEdit({ transactionId: saved.transactionId, seen: saved.seen, receipt, ...held });
        } catch (err) {
          if (!editMovedBy(err)) throw err;
          // (what's typed here: the day, a loan's amount, the cash reference and the remarks)
          return askMoved({
            day: indiaDay(receipt.dateTime as Date | string),
            amount: held.moved ? String(held.moved.total) : "",
            cashRef: receipt.cashReferenceNumber ?? "",
            remarks: receipt.remarks ?? "",
          });
        }
        router.replace(`/history/${saved.transactionId}/edit/done`);
      },
    },
  });
  return (
    <ReceiptEntryProvider value={state}>
      <ReceiptEntryView title={te("title")} />
      {editMoved.dialog}
    </ReceiptEntryProvider>
  );
}
