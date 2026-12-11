"use client";

import { useNavigate } from "~/lib/use-navigate";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { indiaDay } from "~/components/account/balance";
import { DrawingProvider } from "~/providers/drawing";
import { type DrawingForEdit, useDrawingForEdit, useSaveDrawingEdit } from "~/providers/drawing-edit";

import { DrawingEntryView } from "../../../transaction/drawing/form";
import { DrawingEntryProvider, useDrawingEntryState } from "../../../transaction/drawing/state";
import { EntryNote } from "../../../transaction/shared/entry-frame";

// /history/[id]/edit for a drawing, from Edit on its voucher (the admin's): its own form, every stage borrowed, opened
// on the saved drawing, money or goods as it was. Money: its Amount (the amount and where it came out of can change,
// the Amount card's Next asks first), then Details; goods: Products, Cart and Details (packs, quantities and godowns
// can change). Nothing changed: Save goes back to its page. Discarding starts it again from the saved one
export function DrawingEditForm({ id }: { id: string }) {
  const [round, setRound] = useState(0);
  return <EditLoader key={round} id={id} onDiscard={() => setRound((r) => r + 1)} />;
}

// waits for it, then opens the form (the products, stock, cash and the banks load in the form, as a new one's)
function EditLoader({ id, onDiscard }: { id: string; onDiscard: () => void }) {
  const te = useTranslations("history.drawing.edit");
  const tce = useTranslations("history.contra.edit");
  const read = useDrawingForEdit(id);
  if (read.loading)
    return (
      <EntryNote title={te("title")} loading>
        {tce("loading")}
      </EntryNote>
    );
  if (read.loadFailed || !read.data)
    return (
      <EntryNote title={te("title")} failed onRetry={read.retry}>
        {tce("loadFailed")}
      </EntryNote>
    );
  // a cancelled one can't be edited, and says so
  if (read.data.editBlockedBy) return <EntryNote title={te("title")}>{tce("cancelled")}</EntryNote>;
  return (
    <DrawingProvider>
      <EditEntry saved={read.data} onDiscard={onDiscard} />
    </DrawingProvider>
  );
}

// a blank box and nothing typed are the same
const text = (v: string | null | undefined) => (v ?? "").trim();

// the drawing form's own state, started from the saved one, with the edit's save in place of a new one's
function EditEntry({ saved, onDiscard }: { saved: DrawingForEdit; onDiscard: () => void }) {
  const te = useTranslations("history.drawing.edit");
  // (Save stays busy until the next page is on screen)
  const router = useNavigate();
  const { saveEdit, saving, saved: done } = useSaveDrawingEdit();
  const state = useDrawingEntryState({
    onDiscard,
    edit: {
      saved,
      saving: saving || router.navigating,
      done,
      save: async (drawing) => {
        // goods as a key: each pack size with how many from each godown, in a fixed order
        const goodsKey = (lines: { productId: string; godowns: { godownId: string; quantity: number }[] }[]) =>
          JSON.stringify(
            lines
              .map((l) => [l.productId, l.godowns.map((g) => [g.godownId, g.quantity]).sort()])
              .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
          );
        // nothing changed: back to its page, nothing saved
        const same =
          indiaDay(drawing.dateTime as Date) === indiaDay(saved.dateTime) &&
          text(drawing.remarks) === text(saved.remarks) &&
          (drawing.kind === "money"
            ? Math.round((drawing.amount ?? 0) * 100) === Math.round(saved.amount * 100) &&
              (drawing.bankDetailsId ?? null) === saved.bankDetailsId &&
              text(drawing.referenceNumber) === text(saved.referenceNumber)
            : goodsKey(drawing.lines ?? []) === goodsKey(saved.lines));
        if (same) return router.replace(`/history/${saved.transactionId}`);
        await saveEdit({ transactionId: saved.transactionId, drawing });
        router.replace(`/history/${saved.transactionId}/edit/done`);
      },
    },
  });
  return (
    <DrawingEntryProvider value={state}>
      <DrawingEntryView title={te("title")} />
    </DrawingEntryProvider>
  );
}
