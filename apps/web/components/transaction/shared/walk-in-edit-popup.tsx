"use client";

import { ChevronLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { FieldMessage } from "~/components/ui/field-message";
import { Sheet } from "~/components/ui/sheet";

import { draftOk, draftProblems, type PartyDraft, PartyFields } from "../../account/party/party-fields";

// Edit details of someone not saved yet (a cash walk-in, or a new customer or supplier typed on the stage): a popup card in two parts, as a saved customer's.
// Personal details with Next, then the address with Save details (Back above it). It works on its own copy, so closing
// it without Save changes nothing. Name and phone optional below ₹50,000 taxable (`needed` false)
export function WalkInEditPopup({
  initial,
  needed,
  fixed,
  asksShortName = false,
  asksPan = false,
  onSave,
  onClose,
}: {
  initial: PartyDraft;
  needed: boolean;
  // (a new customer or supplier: their short name and PAN asked too)
  asksShortName?: boolean;
  asksPan?: boolean;
  // (an edited sale: the name and phone as saved, shown, never typed)
  fixed?: { name: boolean; phone: boolean };
  onSave: (draft: PartyDraft) => void;
  onClose: () => void;
}) {
  const t = useTranslations("accounts.party.form");
  const td = useTranslations("dues.oldDuePopup");
  const [draft, setDraft] = useState(initial);
  const [part, setPart] = useState<"personal" | "addresses">("personal");
  const [tried, setTried] = useState(false);
  const personal = part === "personal";
  const personalBad = Object.values(draftProblems(draft, true, !needed, !needed).party).some(Boolean);
  const allOk = draftOk(draft, true, !needed, !needed);

  // Next: the personal details right first; Save details: everything right
  function next() {
    setTried(true);
    if (personalBad) return;
    setTried(false);
    setPart("addresses");
  }
  function save() {
    setTried(true);
    if (allOk) onSave(draft);
  }

  return (
    <Sheet popup open title={t("editTitle")} closeLabel={t("close")} onClose={onClose}>
      <div className="@container flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-5">
        {/* the address part: Back to the personal details */}
        {!personal && (
          <button
            type="button"
            onClick={() => {
              setTried(false);
              setPart("personal");
            }}
            className="flex min-h-12 w-full items-center gap-1.5 border-b border-chestnut/15 text-left text-sm font-semibold"
          >
            <ChevronLeft className="size-5 shrink-0" aria-hidden />
            {td("back")}
          </button>
        )}
        <PartyFields
          part={part}
          draft={draft}
          onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))}
          tried={tried}
          strict
          asksRemarks={false}
          asksShortName={asksShortName}
          asksPan={asksPan}
          phoneOptional={!needed}
          nameOptional={!needed}
          fixedName={fixed?.name}
          fixedPhone={fixed?.phone}
          rows
          phoneFirst
        />
        {/* Next, then Save details: the full width; what's missing under it, on the right */}
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            data-recheck
            onClick={personal ? next : save}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-control bg-chestnut px-5 text-sm font-semibold text-ivory"
          >
            {personal ? td("next") : t("saveDetails")}
          </button>
        </div>
        {tried && (personal ? personalBad : !allOk) && (
          <FieldMessage className="mt-0 justify-end text-right">{t("errors.fill")}</FieldMessage>
        )}
      </div>
    </Sheet>
  );
}
