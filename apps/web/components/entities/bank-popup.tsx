"use client";

import { ChevronLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { SubmitButton } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { Spinner } from "~/components/ui/icons/spinner";
import { Sheet } from "~/components/ui/sheet";
import { toast } from "~/components/ui/toast";
import { useBank, useBankActions } from "~/providers/accounts";

import { BankFields, type BankDraft, draftFrom, draftInput, draftProblems, emptyDraft } from "../account/bank/bank-fields";
import { Field, FieldRows, SECTION_TITLE } from "../account/party/party-fields";
import { RupeeBox } from "../transaction/other/party-detail-form";
import { PartyActiveField } from "./party-active-field";

// the popup's four steps, in order, and the fields each one checks
const STEPS = ["bank", "account", "upi", "other"] as const;
type Step = (typeof STEPS)[number];
const FIELDS = {
  bank: ["ifscCode", "bankName", "branchName"],
  account: ["accountNumber", "accountNumberAgain", "accountHolderName", "accountType"],
  upi: ["upiIds"],
  other: [],
} as const;
const TITLE = { bank: "bankDetails", account: "accountDetails", upi: "upiIds" } as const;

// a two-column row of fields (one column on a phone), each label left and its box right
const ROW = "grid grid-cols-1 items-start gap-x-6 gap-y-3 @md:grid-cols-2";

const stepOk = (d: BankDraft, step: Step) => {
  const bad = draftProblems(d);
  return FIELDS[step].every((k) => !bad[k]);
};

// what a failed save means, for the message under the form
function errorKey(err: unknown) {
  const data = (err as { data?: { code?: string } })?.data;
  if (!data) return "network";
  // a clash is the account number or a UPI ID; the server's message says which
  if (data.code === "CONFLICT") return (err as { message?: string }).message?.startsWith("UPI ID") ? "upiTaken" : "taken";
  if (data.code === "BAD_REQUEST") return "check";
  if (data.code === "NOT_FOUND") return "gone";
  return "failed";
}

// + Add bank account (bankId "new") or the tile of one of our bank accounts in Entities: a popup card in four steps, as
// a party's, each label left and its box right: bank details (IFSC, then the bank and branch, locked when the IFSC finds them), Next; account details
// (the account number, typed twice when changed; holder; type), Next; UPI IDs (each with its app, the first the
// default), Next; other details (Balance: the opening balance on 1 April, plus money in the bank, a minus overdrawn;
// Active, when editing: a new account is active), Save. Nothing is saved until Save
export function BankPopup({ bankId, onClose }: { bankId: string | "new" | null; onClose: () => void }) {
  const t = useTranslations("accounts.bank.form");
  const tb = useTranslations("accounts.bank");
  const tp = useTranslations("accounts.party.form");
  const td = useTranslations("dues.oldDuePopup");
  const tc = useTranslations("transactions.chat");
  const open = bankId !== null;
  const adding = bankId === "new";
  const read = useBank(adding ? "" : (bankId ?? ""), open && !adding);
  const { create, update, setActive, refreshAccounts } = useBankActions();

  const [draft, setDraft] = useState<BankDraft | null>(null);
  // Balance as typed, signed: plus, money in the bank (debit); a minus, overdrawn
  const [balance, setBalance] = useState("");
  const [active, setActiveOn] = useState(true);
  const [step, setStep] = useState<Step>("bank");
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // why the Active switch was refused on Save (a balance left), under the switch too
  const [activeError, setActiveError] = useState<string | null>(null);

  // each time it opens: back to the first step, the boxes filled once from what's saved (a live refresh never
  // overwrites what's typed)
  useEffect(() => {
    setDraft(null);
    setStep("bank");
    setTried(false);
    setError(null);
    setActiveError(null);
  }, [bankId]);
  const saved = adding ? null : read.bank;
  useEffect(() => {
    if (!open || draft) return;
    // a new account starts empty
    if (adding) {
      setDraft(emptyDraft());
      setBalance("");
      return;
    }
    if (!saved || saved.id !== bankId) return;
    setDraft(draftFrom(saved));
    const ob = saved.openingBalance;
    setBalance(ob ? `${ob.side === "debit" ? "" : "-"}${ob.amount}` : "");
    setActiveOn(saved.isActive);
  }, [open, draft, saved, bankId, adding]);

  const go = (to: Step) => {
    setTried(false);
    setError(null);
    setStep(to);
  };

  // Next on each step once it's right; Save on the last: the details and the balance, then the Active switch if it was
  // flipped. A step left wrong (typed on, then gone back from) is gone back to
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!draft || !bankId || (!adding && !saved)) return;
    setError(null);
    if (!stepOk(draft, step)) return setTried(true);
    if (step !== "other") return go(STEPS[STEPS.indexOf(step) + 1]!);
    const wrong = STEPS.find((s) => !stepOk(draft, s));
    if (wrong) {
      setStep(wrong);
      return setTried(true);
    }
    try {
      // the signed Balance: its size, and its side by the sign; sent only when it changed (none takes it off)
      const was = saved?.openingBalance ?? null;
      const signed = Number(balance);
      const amount = Math.abs(signed);
      const side = signed < 0 ? ("credit" as const) : ("debit" as const);
      const changed = amount > 0 ? !was || was.amount !== amount || was.side !== side : !!was;
      const done = adding
        ? await create.mutateAsync({ ...draftInput(draft), openingBalance: amount > 0 ? { amount, side } : null })
        : await update.mutateAsync({
            id: bankId,
            ...draftInput(draft),
            ...(changed ? { openingBalance: amount > 0 ? { amount, side } : null } : {}),
          });
      if (!adding && done.isActive !== active) {
        try {
          await setActive.mutateAsync({ id: bankId, isActive: active });
        } catch (err) {
          const code = (err as { data?: { code?: string } })?.data?.code;
          refreshAccounts();
          // the details are saved; only the switch was refused, so it goes back to how it was
          const why = tb(code === "PRECONDITION_FAILED" ? "errors.hasBalance" : code === undefined ? "errors.network" : "errors.failed");
          setActiveOn(done.isActive);
          setActiveError(why);
          return setError(why);
        }
      }
      toast.success(t(adding ? "toast.added" : "toast.saved", { name: `${done.bankName} ••${done.last4}` }));
      refreshAccounts();
      onClose();
    } catch (err) {
      setError(t(`errors.${errorKey(err)}`));
    }
  }
  const missing = tried && !!draft && !stepOk(draft, step);

  return (
    <Sheet popup open={open} title={t(adding ? "addTitle" : "editTitle")} closeLabel={t("close")} onClose={onClose}>
      {!draft ? (
        <p className="flex justify-center py-16 text-chestnut/70">{read.loadFailed ? tb("loadError") : <Spinner />}</p>
      ) : (
        <form onSubmit={(e) => void submit(e)} noValidate className="flex min-h-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overflow-x-hidden px-5 py-5">
            {/* after the first step: back one step, as typed */}
            {step !== "bank" && (
              <button
                type="button"
                onClick={() => go(STEPS[STEPS.indexOf(step) - 1]!)}
                className="flex min-h-12 w-full items-center gap-1.5 border-b border-chestnut/15 text-left text-sm font-semibold"
              >
                <ChevronLeft className="size-5 shrink-0" aria-hidden />
                {td("back")}
              </button>
            )}

            {/* bank details, account details or the UPI IDs: the bank account's own fields, one part a step */}
            {step !== "other" && (
              <section className="@container flex flex-col gap-3">
                <h3 className={SECTION_TITLE}>{t(TITLE[step])}</h3>
                <FieldRows>
                  <BankFields
                    draft={draft}
                    onChange={(patch) => {
                      setError(null);
                      setDraft((d) => (d ? { ...d, ...patch } : d));
                    }}
                    tried={tried}
                    rows
                    part={step}
                  />
                </FieldRows>
              </section>
            )}

            {/* other details: Balance, then (editing) whether it's active */}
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
                    {!adding && (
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
                    )}
                  </div>
                </FieldRows>
              </section>
            )}
          </div>

          {/* Next (Save on the last step), and what's missing or went wrong under it */}
          <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
            <SubmitButton busy={create.isPending || update.isPending || setActive.isPending}>
              {step === "other" ? t(adding ? "save" : "saveDetails") : td("next")}
            </SubmitButton>
            {missing && <FieldMessage className="mt-0">{tc("oldLoanFill")}</FieldMessage>}
            {error && <FieldMessage className="mt-0">{error}</FieldMessage>}
          </footer>
        </form>
      )}
    </Sheet>
  );
}
