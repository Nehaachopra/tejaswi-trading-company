"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { fieldClass, SubmitButton } from "~/components/ui/card-form";
import { Sheet } from "~/components/ui/sheet";
import { cn } from "~/lib/utils";
import { useLedgerActions, useLedgerNameUsed } from "~/providers/accounts";

import { Field, FieldRows } from "../../account/party/party-fields";
import { useChangeConfirm } from "./change-confirm";
import { isBankName, ledgerName } from "./ledger-name";

type Refusal = "empty" | "taken" | "bank";

// the popup Others' + New ledger opens, its Ledger name in a box and Save at the foot: also Edit on a ledger the
// admin named, and + New ledger in Paid to and Received from. Anything more (Others' Balance) goes in `extra`
function LedgerNamePopup({
  title,
  start,
  busy,
  onSave,
  onClose,
  extra,
}: {
  title: string;
  start: string;
  busy: boolean;
  // the name typed (trimmed, not blank): a refusal shows under the box, nothing closes it
  onSave: (name: string) => Promise<Refusal | void>;
  onClose: () => void;
  extra?: React.ReactNode;
}) {
  const t = useTranslations("transactions.other");
  const [typed, setTyped] = useState(start);
  const [error, setError] = useState<Refusal | null>(null);

  // Save: a name typed, then whatever the caller does with it
  async function save() {
    const name = typed.trim();
    if (name === "") return setError("empty");
    // (never a bank's name: a bank is a bank account or a lender)
    if (isBankName(name)) return setError("bank");
    const refused = await onSave(name);
    if (refused) setError(refused);
  }

  return (
    <Sheet popup open title={title} closeLabel={t("cancel")} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        noValidate
        className="flex min-h-0 flex-1 flex-col"
      >
        {/* the name box (and anything the caller adds under it) */}
        <div className="@container flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-5">
          <FieldRows>
            <Field label={t("ledgerName")} required error={!!error && t(error === "taken" ? "errors.taken" : error === "bank" ? "errors.bank" : "missing.name")}>
              <input
                autoFocus
                value={typed}
                maxLength={150}
                onChange={(e) => {
                  setError(null);
                  setTyped(ledgerName(e.target.value));
                }}
                aria-invalid={!!error || undefined}
                className={cn("min-h-11 w-full min-w-0 px-3 text-base", fieldClass(!!error))}
              />
            </Field>
            {extra}
          </FieldRows>
        </div>
        {/* Save at the foot */}
        <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
          <SubmitButton busy={busy}>{t("saveName")}</SubmitButton>
        </footer>
      </form>
    </Sheet>
  );
}

// + New ledger in Paid to and Received from: a name no ledger has (asked of the server), handed back; made only with
// the payment or receipt
export function NewLedgerPopup({
  start,
  onUse,
  onClose,
}: {
  start: string;
  onUse: (name: string) => void;
  onClose: () => void;
}) {
  const t = useTranslations("transactions.other");
  const nameUsed = useLedgerNameUsed();
  const [checking, setChecking] = useState(false);
  return (
    <LedgerNamePopup
      title={t("newLedgerTitle")}
      start={ledgerName(start)}
      busy={checking}
      onClose={onClose}
      onSave={async (name) => {
        setChecking(true);
        try {
          if (await nameUsed(name)) return "taken";
        } catch {
          // no answer: the payment's or receipt's own save checks again
        } finally {
          setChecking(false);
        }
        onUse(name);
      }}
    />
  );
}

// Edit on a picked ledger the admin named (not a party's or entity's), in Others, Paid to and Received from: Save
// renames it at once; unchanged just closes. `confirm` (an Others entry being edited, the side's label): Save asks
// first, Go back leaving the popup open, and the new name goes to `onPending`, saved only with the edit
export function RenameLedgerPopup({
  ledgerId,
  name,
  taken,
  confirm,
  onPending,
  onSaved,
  onClose,
}: {
  ledgerId: string;
  name: string;
  // another ledger already has this name (Others knows its list; elsewhere the server refuses it)
  taken?: (name: string) => boolean;
  confirm?: string;
  onPending?: (name: string) => void;
  onSaved: (name: string) => void;
  onClose: () => void;
}) {
  const t = useTranslations("transactions.other");
  const { update, refreshAccounts } = useLedgerActions();
  const { ask, dialog } = useChangeConfirm();
  return (
    <>
    {dialog}
    <LedgerNamePopup
      title={t("editLedgerTitle")}
      start={name}
      busy={update.isPending}
      onClose={onClose}
      onSave={async (next) => {
        if (next === name.trim()) return onClose();
        if (next.toLowerCase() !== name.trim().toLowerCase() && taken?.(next)) return "taken";
        // (an edited entry: asked first; Go back keeps the popup)
        if (confirm && !(await ask({ label: confirm, old: name, now: next }))) return;
        // (an edit: kept until the edit is saved)
        if (onPending) return onPending(next);
        try {
          await update.mutateAsync({ id: ledgerId, name: next });
        } catch {
          return "taken";
        }
        refreshAccounts();
        onSaved(next);
      }}
    />
    </>
  );
}
