"use client";

import { Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { useNavigate } from "~/lib/use-navigate";
import { ConfirmDialog } from "~/components/ui/confirm-dialog";
import { QUIET_ON_IVORY } from "~/components/ui/page-styles";
import { Hint } from "~/components/ui/hint";
import { toast } from "~/components/ui/toast";
import { useLedgerDelete } from "~/providers/accounts";

// a ledger page's Delete, in its head's buttons: only for a ledger with no transactions (its opening balance goes with
// it), and with it the party, bank account or lender it belongs to. Asked first in a popup card. A built-in ledger (Cash, GST,
// Capital ...) or one with transactions has no button; when something else stops it (orders, a leased property, dues, a
// login), why sits under the button as a hint (red once tapped)
export function DeleteLedger({ ledgerId, name, backTo }: { ledgerId: string; name: string; backTo: string }) {
  const t = useTranslations("accounts.deleteLedger");
  // (the popup stays, busy, until the page it goes back to is on screen)
  const router = useNavigate();
  const { deletable, remove, refreshAll } = useLedgerDelete(ledgerId);
  const [confirming, setConfirming] = useState(false);
  // tapped while it can't be deleted: the reason turns red
  const [tried, setTried] = useState(false);

  // no button for a built-in ledger or one with transactions (never deletable); the other refusals keep it, with why
  if (!deletable || deletable.reason === "builtIn" || deletable.reason === "entries") return null;
  const refused = !deletable.ok && deletable.reason;

  async function onDelete() {
    try {
      await remove.mutateAsync({ id: ledgerId });
      toast.success(t("done", { name }));
      router.replace(backTo);
      refreshAll();
    } catch (err) {
      const code = (err as { data?: { code?: string } })?.data?.code;
      setConfirming(false);
      toast.error(t(code === undefined ? "network" : code === "PRECONDITION_FAILED" ? "inUse" : "failed"));
      refreshAll();
    }
  }

  return (
    <div className="flex w-full flex-col gap-1 sm:w-auto sm:items-end">
      <button
        type="button"
        onClick={() => (refused ? setTried(true) : setConfirming(true))}
        className={QUIET_ON_IVORY}
      >
        <Trash2 className="size-4" aria-hidden /> {t("button")}
      </button>
      {/* why it can't be deleted: the shared hint, then red once tapped */}
      {refused &&
        (tried ? (
          <p role="alert" className="text-xs text-danger">
            {t(`reasons.${refused}`)}
          </p>
        ) : (
          <Hint className="text-xs">{t(`reasons.${refused}`)}</Hint>
        ))}

      {/* the confirmation before deleting */}
      <ConfirmDialog
        open={confirming}
        title={t("title", { name })}
        body={t("body")}
        confirmLabel={t("confirm")}
        cancelLabel={t("cancel")}
        busy={remove.isPending || router.navigating}
        onConfirm={() => void onDelete()}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}
