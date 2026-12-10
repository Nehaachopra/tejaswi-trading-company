"use client";

import { ChevronLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { fieldClass, SubmitButton } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { Sheet } from "~/components/ui/sheet";
import { toast } from "~/components/ui/toast";
import { titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";
import { useLedgerActions } from "~/providers/accounts";
import type { RouterOutputs } from "@repo/trpc/client";

import { PartyActiveField } from "../entities/party-active-field";
import { RupeeBox } from "../transaction/other/party-detail-form";
import { usualSide } from "./balance";
import { Field, FieldRows, SECTION_TITLE } from "./party/party-fields";

type Ledger = RouterOutputs["accounts"]["ledger"]["get"];

// a two-column row of fields (one column on a phone), each label left and its box right
const ROW = "grid grid-cols-1 items-start gap-x-6 gap-y-3 @md:grid-cols-2";
const input = (bad: boolean) => cn("min-h-11 w-full min-w-0 px-3 text-base placeholder:text-chestnut/60", fieldClass(bad));

// a ledger the admin added: Edit on its page opens this popup card in two steps, as a lender's edit: ledger details (the
// name), Next; other details (Balance, its opening balance on 1 April, plus on the side its head usually takes; Active,
// only at zero balance), Save. Nothing is saved until Save
export function LedgerEditPopup({ ledger, open, onClose }: { ledger: Ledger; open: boolean; onClose: () => void }) {
  const t = useTranslations("accounts.ledgerForm");
  const tp = useTranslations("accounts.party.form");
  const tm = useTranslations("accounts.ledgerMenu");
  const { update, setActive, refreshAccounts } = useLedgerActions();
  const usual = usualSide(ledger.head);

  const [name, setName] = useState("");
  // Balance as typed, signed: plus on the head's usual side, a minus the other way
  const [balance, setBalance] = useState("");
  const [active, setActiveOn] = useState(true);
  const [step, setStep] = useState<"details" | "other">("details");
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // why the Active switch was refused on Save (a balance left), under the switch too
  const [activeError, setActiveError] = useState<string | null>(null);

  // each time it opens: back to the first step, the boxes filled once from what's saved
  useEffect(() => {
    if (!open) return;
    setName(titleCase(ledger.name));
    const ob = ledger.openingBalance;
    setBalance(ob ? `${ob.side === usual ? "" : "-"}${ob.amount}` : "");
    setActiveOn(ledger.isActive);
    setStep("details");
    setTried(false);
    setError(null);
    setActiveError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const bad = { name: name.trim() === "" };
  const show = (k: keyof typeof bad) => tried && bad[k];

  // Next once the name is right; Save on the last step: the name and balance, then the Active switch if flipped
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (bad.name) {
      setStep("details");
      return setTried(true);
    }
    if (step === "details") {
      setTried(false);
      return setStep("other");
    }
    try {
      // the signed Balance: its size, and its side by the sign; sent only when it changed (none takes it off)
      const was = ledger.openingBalance;
      const signed = Number(balance);
      const amount = Math.abs(signed);
      const side = signed < 0 ? (usual === "debit" ? "credit" : "debit") : usual;
      const changed = amount > 0 ? !was || was.amount !== amount || was.side !== side : !!was;
      const done = await update.mutateAsync({
        id: ledger.id,
        name: name.trim(),
        ...(changed ? { openingBalance: amount > 0 ? { amount, side } : null } : {}),
      });
      if (done.isActive !== active) {
        try {
          await setActive.mutateAsync({ id: ledger.id, isActive: active });
        } catch (err) {
          const code = (err as { data?: { code?: string } })?.data?.code;
          refreshAccounts();
          // the rest is saved; only the switch was refused, so it goes back to how it was
          const why = tm(code === "PRECONDITION_FAILED" ? "errors.hasBalance" : code === undefined ? "errors.network" : "errors.failed");
          setActiveOn(done.isActive);
          setActiveError(why);
          return setError(why);
        }
      }
      toast.success(t("toast.saved", { name: titleCase(done.name) }));
      refreshAccounts();
      onClose();
    } catch (err) {
      const data = (err as { data?: { code?: string } })?.data;
      setError(t(`errors.${!data ? "network" : data.code === "CONFLICT" ? "taken" : "failed"}`));
    }
  }

  return (
    <Sheet popup open={open} title={t("editTitle")} closeLabel={t("close")} onClose={onClose}>
      <form onSubmit={(e) => void submit(e)} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overflow-x-hidden px-5 py-5">
          {/* on the second step: back to the name, as typed */}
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
              {t("back")}
            </button>
          )}

          {/* ledger details: the name */}
          {step === "details" && (
            <section className="@container flex flex-col gap-3">
              <h3 className={SECTION_TITLE}>{t("details")}</h3>
              <FieldRows>
                <div className={ROW}>
                  <Field label={t("name")} required error={show("name") && t("errors.fill")}>
                    <input
                      value={name}
                      maxLength={150}
                      onChange={(e) => {
                        setError(null);
                        setName(e.target.value);
                      }}
                      aria-invalid={show("name") || undefined}
                      className={input(show("name"))}
                    />
                  </Field>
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
          <SubmitButton busy={update.isPending || setActive.isPending}>{step === "other" ? t("saveEdit") : t("next")}</SubmitButton>
          {tried && bad.name && <FieldMessage className="mt-0">{t("errors.fill")}</FieldMessage>}
          {error && <FieldMessage className="mt-0">{error}</FieldMessage>}
        </footer>
      </form>
    </Sheet>
  );
}
