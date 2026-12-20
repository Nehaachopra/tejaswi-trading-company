"use client";

import { useNavigate } from "~/lib/use-navigate";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { indiaDay } from "~/components/account/balance";
import { dayInWords } from "~/components/ui/date-input";
import { rupees } from "~/lib/format";

import { PaymentProvider } from "~/providers/payment";
import { type PaymentForEdit, usePaymentForEdit, useSavePaymentEdit } from "~/providers/payment-edit";

import { EntryNote } from "../../../transaction/shared/entry-frame";
import { PaymentEntryView } from "../../../transaction/payment/form";
import { PaymentEntryProvider, type PaymentTyped, usePaymentEntryState } from "../../../transaction/payment/state";
import { editMovedBy, editorOf, type MovedField, useEditMoved } from "../../../transaction/shared/edit-moved";
import { paymentUnchanged } from "./unchanged";

// /history/[id]/edit for a payment, from Edit payment on its voucher (the admin's): the payment form itself, every
// stage borrowed, opened on the saved payment. What it was paid for (and who was paid, under a head with TDS) stays;
// Paid to, GST, loan terms, the amount with where it's paid from, and the details can change, the day within its own
// month. Saved over it and on to Edit successful; discarding starts it again from the saved payment
export function PaymentEditForm({ id }: { id: string }) {
  const [round, setRound] = useState(0);
  return <EditLoader key={round} id={id} onDiscard={() => setRound((r) => r + 1)} />;
}

// waits for the payment, then opens the form (cash and the banks load in the form, as a new payment's). The payment is
// copied once as it opens: a later read (someone else's edit) never changes the form under the hands; Save then finds
// it, asks which changes stay, and the form opens again on the payment as it is now
type Opened = { saved: PaymentForEdit; typed?: PaymentTyped; round: number };
function EditLoader({ id, onDiscard }: { id: string; onDiscard: () => void }) {
  const te = useTranslations("history.payment.edit");
  const th = useTranslations("history");
  const read = usePaymentForEdit(id);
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
  if (opened.saved.editBlockedBy)
    return <EntryNote title={te("title")}>{th(`payment.editBlocked.${opened.saved.editBlockedBy}`)}</EntryNote>;
  return (
    <PaymentProvider>
      <EditEntry
        key={opened.round}
        saved={opened.saved}
        typed={opened.typed}
        onDiscard={onDiscard}
        reload={read.reload}
        onReopen={(now, typed) => setOpened({ saved: now, typed, round: opened.round + 1 })}
      />
    </PaymentProvider>
  );
}

// the payment form's own state, started from the saved payment, with the edit's save in place of a new one's
function EditEntry({
  saved,
  typed,
  onDiscard,
  reload,
  onReopen,
}: {
  saved: PaymentForEdit;
  typed?: PaymentTyped;
  onDiscard: () => void;
  reload: () => Promise<PaymentForEdit | null>;
  onReopen: (now: PaymentForEdit, typed: PaymentTyped) => void;
}) {
  const te = useTranslations("history.payment.edit");
  const th = useTranslations("history.timeline.fields");
  // (Save stays busy until the next page is on screen)
  const router = useNavigate();
  const locale = useLocale();
  const { saveEdit, saving, saved: done } = useSavePaymentEdit();
  const editMoved = useEditMoved();

  // someone else saved an edit meanwhile: each field as this form opened it, as saved now and as typed here; what
  // stays is asked, then the form opens again on the payment as it is now with those
  async function askMoved(yours: Required<PaymentTyped>) {
    const now = await reload();
    // (not read again: said as any save that couldn't reach the server)
    if (!now) throw new Error("reload failed");
    const asDay = (v: string) => (v ? dayInWords(v, locale) : "");
    const fields: MovedField[] = [
      { key: "day", label: th("date"), was: indiaDay(saved.dateTime), theirs: indiaDay(now.dateTime), yours: yours.day, show: asDay },
      { key: "amount", label: th("total"), was: String(saved.amount), theirs: String(now.amount), yours: yours.amount, show: (v: string) => rupees(Number(v) || 0) },
      { key: "cashRef", label: th("cashReference"), was: saved.cashReferenceNumber ?? "", theirs: now.cashReferenceNumber ?? "", yours: yours.cashRef, show: (v: string) => v },
      { key: "remarks", label: th("remarks"), was: saved.remarks ?? "", theirs: now.remarks ?? "", yours: yours.remarks, show: (v: string) => v },
    ];
    editMoved.ask({
      kind: "payment",
      who: editorOf(saved.lastEdit, now.lastEdit),
      fields,
      // what stays typed: each field's side; theirs is simply what's saved now
      done: (side) =>
        onReopen(now, {
          ...(side("day") === "yours" ? { day: yours.day } : {}),
          ...(side("amount") === "yours" ? { amount: yours.amount } : {}),
          ...(side("cashRef") === "yours" ? { cashRef: yours.cashRef } : {}),
          ...(side("remarks") === "yours" ? { remarks: yours.remarks } : {}),
        }),
    });
  }

  const state = usePaymentEntryState({
    isAdmin: true,
    onDiscard,
    edit: {
      saved,
      typed,
      saving: saving || router.navigating,
      done,
      save: async (payment) => {
        // nothing changed: back to its page, nothing saved
        if (paymentUnchanged(saved, payment)) return router.replace(`/history/${saved.transactionId}`);
        try {
          await saveEdit({ transactionId: saved.transactionId, seen: saved.seen, payment });
        } catch (err) {
          if (!editMovedBy(err)) throw err;
          // (what's typed here: the day, the amount, the cash reference and the remarks)
          return askMoved({
            day: indiaDay(payment.dateTime as Date | string),
            amount: String(payment.amount),
            cashRef: payment.cashReferenceNumber ?? "",
            remarks: payment.remarks ?? "",
          });
        }
        router.replace(`/history/${saved.transactionId}/edit/done`);
      },
    },
  });
  return (
    <PaymentEntryProvider value={state}>
      <PaymentEntryView title={te("title")} />
      {editMoved.dialog}
    </PaymentEntryProvider>
  );
}
