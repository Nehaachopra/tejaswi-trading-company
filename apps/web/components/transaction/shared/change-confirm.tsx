"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { createPortal } from "react-dom";

import { ConfirmDialog } from "~/components/ui/confirm-dialog";

type Change = { label: string; old: string; now: string };

// an edit's "Save these changes to the ledger?" over a popup's Save, as the Others edit asks on a card's Next: what changes
// on the right, the old one struck through on top and the new one under it (the same name: just the name). `ask`
// waits for the answer: Yes is true, Go back false
export function useChangeConfirm() {
  const te = useTranslations("transactions.other.edit");
  const [asking, setAsking] = useState<{ change: Change; answer: (go: boolean) => void } | null>(
    null,
  );
  const ask = (change: Change) =>
    new Promise<boolean>((resolve) =>
      setAsking({
        change,
        answer: (go) => {
          setAsking(null);
          resolve(go);
        },
      }),
    );
  const c = asking?.change;
  // (put at the page's end once asked, after the popup, so it shows on top of it rather than hidden behind)
  const dialog =
    asking &&
    createPortal(
      <ConfirmDialog
        open
        tone="danger"
        title={te("confirmSave")}
        body={
          c && (
            <span className="flex flex-wrap items-baseline justify-between gap-x-4">
              <span>{c.label}</span>
              <span className="flex flex-col items-end text-right">
                {c.old.trim().toLowerCase() !== c.now.trim().toLowerCase() && (
                  <s className="opacity-60">{c.old}</s>
                )}
                <b>{c.now}</b>
              </span>
            </span>
          )
        }
        confirmLabel={te("confirmYes")}
        cancelLabel={te("confirmNo")}
        busy={false}
        onConfirm={() => asking?.answer(true)}
        onCancel={() => asking?.answer(false)}
      />,
      document.body,
    );
  return { ask, dialog };
}
