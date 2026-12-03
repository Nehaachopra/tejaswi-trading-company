"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { FieldMessage } from "~/components/ui/field-message";
import { useSaveNewParty } from "~/providers/accounts";

import {
  draftInput as partyInput,
  draftOk as partyOk,
  emptyDraft as emptyParty,
  type PartyDraft,
} from "../../account/party/party-fields";
import { type Pickable } from "../pickers/ledger-picker";

// Cancel and Save under a new individual lender's details (a loan received, an old loan we took): Save adds them as a
// party now and hands back their ledger to pick, Cancel lets go of them. Something missing (or a phone someone else
// has) marks it red with a line under the buttons
export function NewPartySave({
  draft,
  setDraft,
  matched,
  markTried,
  onSaved,
  onCancel,
}: {
  draft: PartyDraft;
  setDraft: (draft: PartyDraft) => void;
  matched: Pickable | null;
  // the form's red marks turned on
  markTried: () => void;
  onSaved: (ledger: Pickable) => void;
  onCancel: () => void;
}) {
  const t = useTranslations("transactions.lender");
  const { saveParty, savingParty } = useSaveNewParty();
  const [missing, setMissing] = useState(false);
  const [failed, setFailed] = useState(false);

  async function save() {
    markTried();
    const ok = !matched && partyOk(draft, true);
    setMissing(!ok);
    if (!ok) return;
    setFailed(false);
    try {
      const ledger = await saveParty(partyInput(draft), { purpose: "receipt", receiptKind: "loanTaken", paymentKind: null, payee: null });
      if (!ledger) return setFailed(true);
      setDraft(emptyParty());
      onSaved(ledger);
    } catch {
      setFailed(true);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1.5">
      {/* Cancel, then Save */}
      <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
        <button
          type="button"
          onClick={() => {
            setDraft(emptyParty());
            onCancel();
          }}
          className="min-h-11 w-full rounded-control border border-chestnut/50 px-5 text-sm font-semibold hover:border-chestnut sm:w-auto"
        >
          {t("cancel")}
        </button>
        <button
          type="button"
          data-recheck
          onClick={() => void save()}
          aria-busy={savingParty}
          className="min-h-11 w-full rounded-control bg-chestnut px-5 text-sm font-semibold text-ivory aria-busy:opacity-80 sm:w-auto"
        >
          {t("save")}
        </button>
      </div>
      {missing && <FieldMessage className="mt-0">{t("fillMarked")}</FieldMessage>}
      {failed && <FieldMessage className="mt-0">{t("saveFailed")}</FieldMessage>}
    </div>
  );
}
