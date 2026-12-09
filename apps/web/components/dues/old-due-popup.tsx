"use client";

import { ChevronLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { SubmitButton } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { Sheet } from "~/components/ui/sheet";

import { PartyFields } from "../account/party/party-fields";
import { OldLoanTerms, OldLoanWho, useOldLoan } from "../transaction/loans/old-loan-form";
import { PartyPick } from "../transaction/pickers/party-finder";
import { chip } from "../transaction/receipt/shared";
import type { DueKind } from "./due-kinds";

// + Old due on a Dues page, as a popup card in two parts: who (as payment's old loan: the kind of lender for a loan we
// took, then the party or lender), then how much, the day and its terms (a debtor's or creditor's: only how much, billed
// on and due by). Next moves on once who is complete; Save adds it and closes the popup
export function OldDuePopup({ kind, open, onClose }: { kind: DueKind; open: boolean; onClose: () => void }) {
  const t = useTranslations("dues");
  const tc = useTranslations("transactions.chat");
  const tp = useTranslations("transactions.payment.form");
  const loan = useOldLoan(kind === "loanGiven", kind === "debtor" || kind === "creditor" ? kind : null);
  const [step, setStep] = useState<"who" | "terms">("who");
  const [tried, setTried] = useState(false);

  // each time it opens, a fresh form on the first part
  const { reset } = loan;
  useEffect(() => {
    if (!open) return;
    reset();
    setStep("who");
    setTried(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Next: on to the terms once who is complete; Save: adds it, then closes
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (step === "who") {
      if (!loan.whoDone) return setTried(true);
      setTried(false);
      return setStep("terms");
    }
    if (!loan.termsDone) return setTried(true);
    const id = await loan.save();
    if (id) onClose();
  };
  const missing = tried && !(step === "who" ? loan.whoDone : loan.termsDone);

  return (
    <Sheet popup open={open} title={t("oldDue")} closeLabel={t("oldDuePopup.close")} onClose={onClose}>
      <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-5 py-5">
          {step === "who" ? (
            <OldLoanWho
              loan={loan}
              tried={tried}
              markTried={() => setTried(true)}
              oneColumn
              keepUntilSaved
              newPartyDetails={(draft, setDraft, match, pickMatch) => (
                <>
                  {/* someone new: as a payment's new party (phone on top, no email, no PAN) */}
                  <PartyFields
                    draft={draft}
                    onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))}
                    tried={tried}
                    strict
                    asksRemarks={false}
                    onAddressesOpen={() => setTried(false)}
                    onlyPhone={!!match}
                    rows
                    phoneFirst
                    asksEmail={false}
                    // a debtor's or creditor's: their billing address only
                    noShipping={kind === "debtor" || kind === "creditor"}
                  />
                  {/* a phone one of ours already has: use them, or change the phone */}
                  {match?.party && (
                    <div className="flex flex-col gap-3 rounded-control border border-chestnut/40 bg-chestnut/4 p-3">
                      <span className="text-xs font-semibold">{tc("q.phoneMatch")}</span>
                      <PartyPick ledger={match} party={match.party} />
                      <div className="flex flex-wrap gap-2">
                        <button type="button" onClick={() => pickMatch(match)} className={chip(true)}>
                          {tp("useThem")}
                        </button>
                        <button
                          type="button"
                          onClick={() => setDraft((d) => ({ ...d, phone: "" }))}
                          className={chip(false)}
                        >
                          {tc("changePhone")}
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            />
          ) : (
            <div className="flex flex-col gap-4">
              {/* back to who */}
              <button
                type="button"
                onClick={() => {
                  setTried(false);
                  setStep("who");
                }}
                className="flex min-h-12 w-full items-center gap-1.5 border-b border-chestnut/15 text-left text-sm font-semibold"
              >
                <ChevronLeft className="size-5 shrink-0" aria-hidden />
                {t("oldDuePopup.back")}
              </button>
              <OldLoanTerms loan={loan} tried={tried} oneColumn />
            </div>
          )}
        </div>

        {/* Next (Save on the second part), and what's missing under it */}
        <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
          <SubmitButton busy={loan.saving}>{step === "who" ? t("oldDuePopup.next") : t("chat.save")}</SubmitButton>
          {missing && <FieldMessage className="mt-0">{tc("oldLoanFill")}</FieldMessage>}
        </footer>
      </form>
    </Sheet>
  );
}
