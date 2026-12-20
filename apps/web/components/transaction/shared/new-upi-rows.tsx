"use client";

import { appOfUpi, UPI_HANDLES, type UpiApp, upiFormatOk, upiProblem } from "@repo/trpc/client";
import { Plus, Trash2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { SubmitButton } from "~/components/ui/card-form";
import { ClearButton } from "~/components/ui/clear-button";
import { FieldMessage } from "~/components/ui/field-message";
import { ADD_ON_IVORY, ICON_BUTTON } from "~/components/ui/page-styles";
import { RequiredMark } from "~/components/ui/required-mark";
import { Sheet } from "~/components/ui/sheet";
import { cn } from "~/lib/utils";

import { NewTag } from "../../product/products/new-tag";

import { fieldRow, input, oneLineRow, pickRow } from "./form-basics";
import { PlacePicker } from "./place-picker";

// the UPI apps, as the bank account form lists them
const APPS = Object.keys(UPI_HANDLES) as UpiApp[];

export type NewUpi = { upiId: string; app: UpiApp | null };
export type NewUpiProblem = "empty" | "bad" | "handle" | "app" | "wrongApp" | "taken" | null;

// what's wrong with a typed UPI ID for one of our accounts: nothing typed, not name@bank, not a UPI app's handle, no app
// picked, a known handle but not the picked app's, or another account's
export function newUpiProblem(u: NewUpi, taken: (upiId: string) => boolean): NewUpiProblem {
  const id = u.upiId.trim();
  if (id === "") return "empty";
  if (!upiFormatOk(id)) return "bad";
  if (appOfUpi(id) === null) return "handle";
  if (u.app === null) return "app";
  if (upiProblem(id, u.app) !== null) return "wrongApp";
  if (taken(id)) return "taken";
  return null;
}

// an account by UPI with no UPI ID of ours (the admin's, in the + Source popup): UPI app with + UPI app and ID beside it,
// opening a card that asks the app, then the ID. Once added, the app and the ID as plain rows, × beside the app reopening
// the card to change them. Optional: without one the account is still by UPI, with no QR. Added to the account with the
// transaction
export function NewUpiRows({
  value,
  onChange,
  taken,
  idLabel,
  noApp = false,
}: {
  value: NewUpi;
  onChange: (next: NewUpi) => void;
  // another account's ID: refused in the card
  taken: (upiId: string) => boolean;
  // whose ID it is (none: ours; a lender paid back: theirs)
  idLabel?: string;
  // someone else's (a lender paid back): the ID alone, no app asked
  noApp?: boolean;
}) {
  const t = useTranslations("transactions.receipt.form");
  const tb = useTranslations("accounts.bank.form");
  const tp = useTranslations("products.items");
  const ts = useTranslations("transactions.sale");
  const [open, setOpen] = useState(false);
  const tpf = useTranslations("transactions.payment.form");
  const added = (noApp || value.app !== null) && value.upiId.trim() !== "";

  return (
    <>
      {added ? (
        <>
          {/* added: the app and its ID, each with the New pill (made with the transaction) and × beside it, reopening
              the card to change them */}
          {!noApp && (
            <div className={oneLineRow}>
              <span>
                {t("upiApp")}
                <NewTag show />
              </span>
              <span className="flex min-h-12 items-center justify-end gap-1 pl-3.5 text-base font-semibold">
                {tb(`providers.${value.app!}`)}
                <ClearButton surface="ivory" label={t("editUpi")} onClear={() => setOpen(true)} />
              </span>
            </div>
          )}
          <div className={oneLineRow}>
            <span>
              {idLabel ?? t("ourUpi")}
              <NewTag show />
            </span>
            <span className="flex min-h-12 min-w-0 items-center justify-end gap-1 pl-3.5 text-base font-semibold">
              <span className="min-w-0 break-all">{value.upiId}</span>
              <ClearButton surface="ivory" label={t("editUpi")} onClear={() => setOpen(true)} />
            </span>
          </div>
        </>
      ) : (
        // nothing yet: UPI app, with the button that opens the card beside it
        <div className={pickRow}>
          <span>{noApp ? idLabel : t("upiApp")}</span>
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-haspopup="dialog"
            className={cn(ADD_ON_IVORY, "justify-self-end")}
          >
            <Plus className="size-4" aria-hidden /> {noApp ? tpf("addPayeeUpi") : t("addUpi")}
          </button>
        </div>
      )}

      <Sheet
        popup
        open={open}
        title={noApp ? tpf("addPayeeUpi") : t("addUpiTitle")}
        closeLabel={tp("close")}
        onClose={() => setOpen(false)}
        // one added: a bin beside the ✕, taking the app and ID off (back to + UPI app and ID)
        actions={
          added && (
            <>
              <button
                type="button"
                onClick={() => {
                  onChange({ upiId: "", app: null });
                  setOpen(false);
                }}
                aria-label={ts("remove")}
                title={ts("remove")}
                className={`${ICON_BUTTON} p-2 text-danger`}
              >
                <Trash2 className="size-5" aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={tp("close")}
                className={`${ICON_BUTTON} p-2`}
              >
                <X className="size-5" aria-hidden />
              </button>
            </>
          )
        }
      >
        {/* (a fresh form each time it opens, with what was added to change) */}
        {open && (
          <NewUpiForm
            initial={value}
            taken={taken}
            idLabel={idLabel}
            noApp={noApp}
            onAdd={(next) => {
              onChange(next);
              setOpen(false);
            }}
          />
        )}
      </Sheet>
    </>
  );
}

// the card: the app first; once picked, the ID. Another app clears the ID typed. Mistakes show once Add is tapped
function NewUpiForm({
  initial,
  taken,
  idLabel,
  noApp = false,
  onAdd,
}: {
  initial: NewUpi;
  taken: (upiId: string) => boolean;
  idLabel?: string;
  noApp?: boolean;
  onAdd: (next: NewUpi) => void;
}) {
  const t = useTranslations("transactions.receipt.form");
  const tb = useTranslations("accounts.bank.form");
  const tp = useTranslations("products.items");
  const [upi, setUpi] = useState<NewUpi>(initial);
  const [tried, setTried] = useState(false);
  // (no app asked: one from a UPI app's handle is enough)
  const problem = noApp
    ? ((["empty", "bad", "handle", "taken"] as const).find(
        (p) => p === newUpiProblem({ ...upi, app: appOfUpi(upi.upiId.trim()) }, taken),
      ) ?? null)
    : newUpiProblem(upi, taken);
  const appBad = !noApp && tried && upi.app === null;
  const bad = tried && (noApp || upi.app !== null) && problem !== null;

  function add(e: React.FormEvent) {
    e.preventDefault();
    // (this card sits inside the + Source popup's form in React's tree: without this, its submit would submit that one too)
    e.stopPropagation();
    setTried(true);
    if (problem !== null) return;
    onAdd({ app: upi.app, upiId: upi.upiId.trim() });
  }

  return (
    <form onSubmit={add} noValidate className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-5 [&_input]:text-right">
        {/* the app it's in: name left, the apps in an accordion right */}
        {!noApp && (
          <div className={pickRow}>
            <span>
              {t("upiApp")}
              <RequiredMark />
            </span>
            <PlacePicker
              quiet
              bare
              alignEnd
              label={t("upiApp")}
              places={APPS.map((a) => ({ id: a, name: tb(`providers.${a}`), disabled: false }))}
              value={upi.app}
              // another app: the ID typed for the last one starts again
              onPick={(a) => setUpi((u) => (u.app === a ? u : { app: a, upiId: "" }))}
              invalid={appBad}
            />
            {appBad && <FieldMessage className="mt-0">{tb("upiPickApp")}</FieldMessage>}
          </div>
        )}
        {/* once the app is picked: the ID, lowercase, letters, digits and . @ _ - only */}
        {(noApp || upi.app) && (
          <label className={fieldRow}>
            <span>
              {idLabel ?? t("ourUpi")}
              <RequiredMark />
            </span>
            <input
              type="text"
              inputMode="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoFocus
              value={upi.upiId}
              maxLength={255}
              onChange={(e) => {
                const next = e.target.value.toLowerCase().replace(/[^a-z0-9.@_-]/g, "");
                setUpi((u) => ({ ...u, upiId: next }));
              }}
              placeholder="name@bank"
              aria-invalid={bad || undefined}
              className={input(bad)}
            />
            {bad && (
              <FieldMessage className="mt-0">
                {problem === "empty"
                  ? t("ourUpiEmpty")
                  : problem === "handle"
                    ? t("ourUpiHandle", { handle: `@${upi.upiId.trim().split("@")[1]}` })
                    : problem === "wrongApp"
                      ? tb("upiWrongHandle", { app: tb(`providers.${upi.app}`) })
                      : problem === "taken"
                        ? t("ourUpiTaken")
                        : t("ourUpiBad")}
              </FieldMessage>
            )}
          </label>
        )}
      </div>

      {/* Add, always tappable */}
      <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
        <SubmitButton busy={false} keepFocus>
          {tp("form.add")}
        </SubmitButton>
      </footer>
    </form>
  );
}
