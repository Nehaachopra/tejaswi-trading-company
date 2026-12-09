"use client";

import { ChevronLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { fieldClass, SubmitButton } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { Spinner } from "~/components/ui/icons/spinner";
import { Sheet } from "~/components/ui/sheet";
import { cn } from "~/lib/utils";
import { useLender, useLenderActions } from "~/providers/entities";

import { Field, FieldRows, SECTION_TITLE } from "../account/party/party-fields";
import { RupeeBox } from "../transaction/other/party-detail-form";
import { BankNamePick } from "../transaction/loans/lender-fields";
import { fieldRow } from "../transaction/shared/form-basics";
import { PartyActiveField } from "./party-active-field";

const PAN_RE = /^[A-Z]{5}\d{4}[A-Z]$/;
// a two-column row of fields (one column on a phone), each label left and its box right
const ROW = "grid grid-cols-1 items-start gap-x-6 gap-y-3 @md:grid-cols-2";
const input = (bad: boolean) => cn("min-h-11 w-full min-w-0 px-3 text-base placeholder:text-chestnut/60", fieldClass(bad));

// the tile of a bank or NBFC in Entities → Lender: a popup card in two steps, as a party's edit, each label left and its
// box right: lender details (its type, fixed; the name, picked from the banks for a bank; the branch; an NBFC's PAN),
// Next; other details (Balance: the opening balance of its Bank loans ledger on 1 April, plus we owe it; Active), Save.
// Nothing is saved until Save
export function LenderEditPopup({ lenderId, onClose }: { lenderId: string | null; onClose: () => void }) {
  const t = useTranslations("lenders");
  const tf = useTranslations("transactions.lender");
  const tl = useTranslations("transactions.loan");
  const tp = useTranslations("accounts.party.form");
  const td = useTranslations("dues.oldDuePopup");
  const tc = useTranslations("transactions.chat");
  const open = lenderId !== null;
  const read = useLender(lenderId);
  const { update, setActive, refreshLenders } = useLenderActions();

  const [loaded, setLoaded] = useState(false);
  const [name, setName] = useState("");
  const [branch, setBranch] = useState("");
  const [pan, setPan] = useState("");
  // Balance as typed, signed: plus, we owe it (Bank loans' usual side); a minus, it owes us
  const [balance, setBalance] = useState("");
  const [active, setActiveOn] = useState(true);
  const [step, setStep] = useState<"details" | "other">("details");
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // why the Active switch was refused on Save (a loan left to repay), under the switch too
  const [activeError, setActiveError] = useState<string | null>(null);

  // each time it opens: back to the first step, the boxes filled once from what's saved
  useEffect(() => {
    setLoaded(false);
    setStep("details");
    setTried(false);
    setError(null);
    setActiveError(null);
  }, [lenderId]);
  const saved = read.lender;
  useEffect(() => {
    if (!open || loaded || !saved || saved.id !== lenderId) return;
    setName(saved.name);
    setBranch(saved.branch ?? "");
    setPan(saved.pan ?? "");
    const ob = saved.openingBalance;
    setBalance(ob ? `${ob.side === "credit" ? "" : "-"}${ob.amount}` : "");
    setActiveOn(saved.isActive);
    setLoaded(true);
  }, [open, loaded, saved, lenderId]);

  const nbfc = saved?.type === "nbfc";
  const bad = {
    name: name.trim() === "",
    branch: branch.trim() === "",
    pan: pan !== "" && !PAN_RE.test(pan),
  };
  const detailsOk = !bad.name && !bad.branch && !bad.pan;
  const show = (k: keyof typeof bad) => tried && bad[k];

  // Next once the details are right; Save on the last step: the details and the balance, then the Active switch if it
  // was flipped
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!saved || !lenderId) return;
    setError(null);
    if (!detailsOk) {
      setStep("details");
      return setTried(true);
    }
    if (step === "details") {
      setTried(false);
      return setStep("other");
    }
    try {
      // the signed Balance: its size, and its side by the sign; sent only when it changed (none takes it off)
      const was = saved.openingBalance;
      const signed = Number(balance);
      const amount = Math.abs(signed);
      const side = signed < 0 ? ("debit" as const) : ("credit" as const);
      const changed = amount > 0 ? !was || was.amount !== amount || was.side !== side : !!was;
      const done = await update.mutateAsync({
        id: lenderId,
        name: name.trim(),
        branch: branch.trim(),
        pan: nbfc ? pan : "",
        ...(changed ? { openingBalance: amount > 0 ? { amount, side } : null } : {}),
      });
      if (done.isActive !== active) {
        try {
          await setActive.mutateAsync({ id: lenderId, isActive: active });
        } catch (err) {
          const code = (err as { data?: { code?: string } })?.data?.code;
          refreshLenders();
          // the details are saved; only the switch was refused, so it goes back to how it was
          const why = t(code === "PRECONDITION_FAILED" ? "hasLoans" : "failed");
          setActiveOn(done.isActive);
          setActiveError(why);
          return setError(why);
        }
      }
      refreshLenders();
      onClose();
    } catch (err) {
      const code = (err as { data?: { code?: string } })?.data?.code;
      setError(t(code === "CONFLICT" ? "duplicate" : "failed"));
    }
  }

  return (
    <Sheet popup open={open} title={t("editTitle")} closeLabel={t("close")} onClose={onClose}>
      {!loaded || !saved ? (
        <p className="flex justify-center py-16 text-chestnut/70">{read.loadFailed ? t("failed") : <Spinner />}</p>
      ) : (
        <form onSubmit={(e) => void submit(e)} noValidate className="flex min-h-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overflow-x-hidden px-5 py-5">
            {/* on the second step: back to the details, as typed */}
            {step === "other" && (
              <button
                type="button"
                onClick={() => {
                  setTried(false);
                  setError(null);
                  setStep("details");
                }}
                className="flex min-h-12 w-full items-center gap-1.5 border-b border-chestnut/15 text-left text-sm font-semibold"
              >
                <ChevronLeft className="size-5 shrink-0" aria-hidden />
                {td("back")}
              </button>
            )}

            {/* lender details: its type (fixed, as its loans' TDS follows it), name and branch, then an NBFC's PAN */}
            {step === "details" && (
              <section className="@container flex flex-col gap-3">
                <h3 className={SECTION_TITLE}>{t("details")}</h3>
                <FieldRows>
                  <div className="flex flex-col gap-3">
                    <div className={ROW}>
                      <div className={fieldRow}>
                        <span>{t("type")}</span>
                        <span className="flex min-h-11 items-center text-base">{tl(`lenders.${saved.type}`)}</span>
                      </div>
                    </div>
                    <div className={ROW}>
                      <Field label={tf("name")} required error={show("name") && tf(nbfc ? "nbfcNameMissing" : "nameMissing")}>
                        {nbfc ? (
                          <input
                            value={name}
                            maxLength={150}
                            placeholder={tf("namePlaceholder")}
                            onChange={(e) => setName(e.target.value.replace(/[^a-zA-Z &.-]/g, ""))}
                            aria-invalid={show("name") || undefined}
                            className={input(show("name"))}
                          />
                        ) : (
                          <BankNamePick value={name} onChange={setName} invalid={show("name")} />
                        )}
                      </Field>
                      <Field label={tf("branchRequired")} required error={show("branch") && tf("branchTyped")}>
                        <input
                          value={branch}
                          maxLength={100}
                          onChange={(e) => setBranch(e.target.value.replace(/[^a-zA-Z .-]/g, ""))}
                          aria-invalid={show("branch") || undefined}
                          className={input(show("branch"))}
                        />
                      </Field>
                    </div>
                    {nbfc && (
                      <div className={ROW}>
                        <Field label={tf("pan")} error={show("pan") && tf("panBad")}>
                          <input
                            value={pan}
                            maxLength={10}
                            autoCapitalize="characters"
                            placeholder="ABCDE1234F"
                            onChange={(e) => setPan(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
                            aria-invalid={show("pan") || undefined}
                            className={cn(input(show("pan")), "tabular uppercase")}
                          />
                        </Field>
                      </div>
                    )}
                  </div>
                </FieldRows>
              </section>
            )}

            {/* other details: Balance, then whether it's active */}
            {step === "other" && (
              <section className="@container flex flex-col gap-3">
                <h3 className={SECTION_TITLE}>{tp("otherDetails")}</h3>
                <FieldRows>
                  <div className="flex flex-col gap-3">
                    <div className={ROW}>
                      <Field label={tp("balance")}>
                        <RupeeBox
                          value={balance}
                          onChange={(v) => {
                            setError(null);
                            setBalance(v);
                          }}
                          bad={false}
                          negative
                        />
                      </Field>
                    </div>
                    <div className={ROW}>
                      <PartyActiveField
                        on={active}
                        onFlip={(on) => {
                          setActiveError(null);
                          setError(null);
                          setActiveOn(on);
                        }}
                        error={activeError}
                        hint={t("activeHint")}
                      />
                    </div>
                  </div>
                </FieldRows>
              </section>
            )}
          </div>

          {/* Next (Save on the last step), and what's missing or went wrong under it */}
          <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
            <SubmitButton busy={update.isPending || setActive.isPending}>{step === "other" ? t("save") : td("next")}</SubmitButton>
            {tried && !detailsOk && <FieldMessage className="mt-0">{tc("oldLoanFill")}</FieldMessage>}
            {error && <FieldMessage className="mt-0">{error}</FieldMessage>}
          </footer>
        </form>
      )}
    </Sheet>
  );
}
