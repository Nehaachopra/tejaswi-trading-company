"use client";

import { ChevronLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { SubmitButton } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { Spinner } from "~/components/ui/icons/spinner";
import { Sheet } from "~/components/ui/sheet";
import { toast } from "~/components/ui/toast";
import { useLandlord, useLandlordActions } from "~/providers/entities";

import { FieldRows } from "../account/party/party-fields";
import { partyLabel } from "../account/party/party-kinds";
import { LandlordOther } from "./landlord-other";
import { detailsOf, draftOf, errorKey, LandlordFields, type LandlordDraft, problems } from "./landlord-sheet";

// the popup's three steps, in order
const STEPS = ["personal", "address", "other"] as const;
type Step = (typeof STEPS)[number];

// what's still wrong on each step: phone, name and short name; the address (needed in full once GST registered); then
// the GSTIN, PAN and UPI ID
function stepOk(d: LandlordDraft, step: Step) {
  const p = problems(d);
  if (step === "personal") return !p.phone && !p.name && !p.shortName;
  if (step === "address") return !p.address;
  return !p.gstin && !p.pan && !p.upi && !p.address;
}

// the pen on a landlord in Entities → Landlords: a popup card in three steps, as a party's edit, each label left and its
// box right: personal details (phone, name, short name), Next; address details (their one address), Next; other
// details (Balance, GST registered and the GSTIN, PAN, UPI ID, Active), Save. A GSTIN needs the address in full, so Save
// goes back to the address when it's missing; nothing is saved until Save
export function LandlordEditPopup({ landlordId, onClose }: { landlordId: string | null; onClose: () => void }) {
  const t = useTranslations("accounts.party.form");
  const td = useTranslations("dues.oldDuePopup");
  const tc = useTranslations("transactions.chat");
  const tl = useTranslations("landlords");
  const open = landlordId !== null;
  const read = useLandlord(landlordId);
  const { update, setActive, refreshLandlords } = useLandlordActions();
  const [draft, setDraft] = useState<LandlordDraft | null>(null);
  // Balance as typed, signed: plus, we owe them (Rent payable's usual side); a minus, they owe us
  const [balance, setBalance] = useState("");
  const [active, setActiveOn] = useState(true);
  const [step, setStep] = useState<Step>("personal");
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // why the Active switch was refused on Save (a godown still rented, or rent owed), under the switch too
  const [activeError, setActiveError] = useState<string | null>(null);

  // each time it opens: back to the first step, the boxes filled once from what's saved (a live refresh never
  // overwrites what's typed)
  useEffect(() => {
    setDraft(null);
    setStep("personal");
    setTried(false);
    setError(null);
    setActiveError(null);
  }, [landlordId]);
  useEffect(() => {
    const l = read.landlord;
    if (!open || draft || !l || l.id !== landlordId) return;
    setDraft(draftOf(l));
    const ob = l.openingBalance;
    setBalance(ob ? `${ob.side === "credit" ? "" : "-"}${ob.amount}` : "");
    setActiveOn(l.isActive);
  }, [open, read.landlord, draft, landlordId]);

  const set = (patch: Partial<LandlordDraft>) => {
    setError(null);
    setDraft((d) => (d ? { ...d, ...patch } : d));
  };
  const go = (to: Step) => {
    setTried(false);
    setError(null);
    setStep(to);
  };

  // Next on each step once it's right; Save on the last: the details and the balance, then the Active switch if it was
  // flipped
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!draft || !landlordId) return;
    setError(null);
    // (a GSTIN switched on needs the address in full: back there to fill it)
    if (step === "other" && problems(draft).address) {
      setStep("address");
      return setTried(true);
    }
    if (!stepOk(draft, step)) return setTried(true);
    if (step !== "other") return go(STEPS[STEPS.indexOf(step) + 1]!);
    try {
      // the signed Balance: its size, and its side by the sign; sent only when it changed (none takes it off)
      const was = read.landlord?.openingBalance ?? null;
      const signed = Number(balance);
      const amount = Math.abs(signed);
      const side = signed < 0 ? ("debit" as const) : ("credit" as const);
      const changed = amount > 0 ? !was || was.amount !== amount || was.side !== side : !!was;
      const saved = await update.mutateAsync({
        id: landlordId,
        details: detailsOf(draft),
        ...(changed ? { openingBalance: amount > 0 ? { amount, side } : null } : {}),
      });
      if (saved.isActive !== active) {
        try {
          await setActive.mutateAsync({ id: landlordId, isActive: active });
        } catch (err) {
          const code = (err as { data?: { code?: string } })?.data?.code;
          void refreshLandlords();
          const why = tl(code === "PRECONDITION_FAILED" ? "errors.hasGodowns" : code === undefined ? "errors.network" : "errors.failed");
          // the details are saved; only the switch was refused, so it goes back to how it was
          setActiveOn(saved.isActive);
          setActiveError(why);
          return setError(why);
        }
      }
      toast.success(t("toast.saved", { name: partyLabel(saved) }));
      await refreshLandlords();
      onClose();
    } catch (err) {
      setError(t(`errors.${errorKey(err)}`));
    }
  }
  const bad = draft ? problems(draft) : null;
  const missing = tried && !!draft && !stepOk(draft, step);

  return (
    <Sheet popup open={open} title={t("editLandlord")} closeLabel={td("close")} onClose={onClose}>
      {!draft ? (
        <p className="flex justify-center py-16 text-chestnut/70">{read.loadFailed ? t("errors.network") : <Spinner />}</p>
      ) : (
        <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overflow-x-hidden px-5 py-5">
            {/* after the first step: back one step, as typed */}
            {step !== "personal" && (
              <button
                type="button"
                onClick={() => go(STEPS[STEPS.indexOf(step) - 1]!)}
                className="flex min-h-12 w-full items-center gap-1.5 border-b border-chestnut/15 text-left text-sm font-semibold"
              >
                <ChevronLeft className="size-5 shrink-0" aria-hidden />
                {td("back")}
              </button>
            )}

            {/* personal details: phone, then name and short name; then their one address */}
            {step !== "other" && (
              <FieldRows>
                <LandlordFields draft={draft} set={set} tried={tried} part={step === "personal" ? "personal" : "address"} />
              </FieldRows>
            )}

            {/* other details: Balance, GST, PAN, UPI ID, then whether they're active */}
            {step === "other" && (
              <LandlordOther
                draft={draft}
                set={set}
                balance={balance}
                onBalance={(v) => {
                  setError(null);
                  setBalance(v);
                }}
                bad={{ gstin: tried && !!bad?.gstin, pan: tried && !!bad?.pan, upi: tried && !!bad?.upi }}
                active={active}
                onActive={(on) => {
                  setActiveError(null);
                  setError(null);
                  setActiveOn(on);
                }}
                activeError={activeError}
              />
            )}
          </div>

          {/* Next (Save on the last step), and what's missing or went wrong under it */}
          <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
            <SubmitButton busy={update.isPending || setActive.isPending}>{step === "other" ? t("saveDetails") : td("next")}</SubmitButton>
            {missing && <FieldMessage className="mt-0">{tc("oldLoanFill")}</FieldMessage>}
            {error && <FieldMessage className="mt-0">{error}</FieldMessage>}
          </footer>
        </form>
      )}
    </Sheet>
  );
}
