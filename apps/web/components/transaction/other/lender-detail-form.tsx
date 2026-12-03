"use client";

import { ChevronLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { fieldClass, SubmitButton } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { MicField } from "~/components/ui/mic-button";
import { Sheet } from "~/components/ui/sheet";
import { toast } from "~/components/ui/toast";
import { lenderNameChars, placeChars } from "~/lib/format";
import { cn } from "~/lib/utils";
import { useLenderActions, useLenders } from "~/providers/entities";

import { Field, FieldRows } from "../../account/party/party-fields";
import {
  type BankLender,
  BankSearchList,
  BranchSearchList,
  lenderLabel,
} from "../loans/lender-fields";
import { chip, fieldRow } from "../shared/form-basics";
import {
  emptyLenderLoan,
  emptySettle,
  type LenderLoanDraft,
  LenderLoanFields,
  lenderLoanOk,
  OldLoanFields,
  oldLoanOk,
  type SettleDraft,
} from "./lender-loan";
import { type PendingEdit, type PendingEntity, type SameAsOther, sameNewLender } from "./pending-entity";

// lengths follow lenders: name 150, branch 100, PAN 10
const MAX = { name: 150, branch: 100, pan: 10 };
const PAN_RE = /^[A-Z]{5}\d{4}[A-Z]$/;

const input = (bad: boolean) =>
  `min-h-11 w-full min-w-0 px-3 text-base placeholder:text-chestnut/60 ${fieldClass(bad)}`;

// an Others entry's bank or NBFC, as a popup over the page laid out as its party popup but in one part (only four
// fields): Lender (Bank or NBFC, set once: its loans' TDS follows it), the name (a bank picked from the list, an NBFC's
// typed), the branch, and an NBFC's PAN; then Save lender. Edit on a picked lender opens it filled. A new one
// (`onDraft`) isn't saved: Save lender hands it back, to be made with the entry (`pending`: it as typed before)
export type LenderDraft = { type: BankLender; name: string; branch: string; pan: string };

// a new lender's loan, asked on the popup's second part (Next): credited, a new loan's account and terms; debited, an
// old loan's amount left, day taken, account and terms. Given back with Save lender (`onSave`); `atTerms`: opened there
// (Edit terms)
export type NewLenderLoan = {
  side: "credit" | "debit";
  day: string;
  credit: LenderLoanDraft;
  debit: SettleDraft;
  atTerms: boolean;
  // the credit's: the debit's new lender and the account of the loan it settles (the same lender can't have it twice)
  debitLoan?: { lender: PendingEntity | null; account: string } | null;
  onSave: (loan: { credit: LenderLoanDraft } | { debit: SettleDraft }) => void;
};

export function LenderDetailForm({
  lenderId,
  type,
  pending,
  onClose,
  onSaved,
  onDraft,
  onEditDraft,
  loan,
  same,
}: {
  // the credit's: never the debit's own (refused in the popup, its fields started again)
  same?: SameAsOther;
  lenderId?: string;
  // a new one's Bank or NBFC, as picked in Lender type (its row isn't asked again)
  type?: BankLender;
  pending?: LenderDraft;
  // a new one's loan (none: a picked one, whose terms have their own popup)
  loan?: NewLenderLoan;
  onClose: () => void;
  onSaved: (lenderId: string) => void;
  onDraft?: (made: PendingEntity) => void;
  // a picked one's changes, handed back to be saved with the entry
  onEditDraft?: (edited: PendingEdit) => void;
}) {
  const { lenders } = useLenders(true);
  const lender = lenderId ? lenders?.find((l) => l.id === lenderId) : null;
  if (lenderId && !lender) return null;
  return (
    <LenderDetailBody
      same={same}
      lender={lender ?? null}
      preset={type}
      pending={pending}
      onClose={onClose}
      onSaved={onSaved}
      onDraft={lenderId ? undefined : onDraft}
      onEditDraft={lenderId ? onEditDraft : undefined}
      loan={lenderId ? undefined : loan}
    />
  );
}

// the popup's form: a new one (`lender` null) or one being edited, started once from what's saved
function LenderDetailBody({
  lender,
  preset,
  pending,
  onClose,
  onSaved,
  onDraft,
  onEditDraft,
  loan,
  same,
}: {
  same?: SameAsOther;
  lender: {
    id: string;
    type: BankLender;
    name: string;
    branch: string | null;
    pan: string | null;
  } | null;
  preset?: BankLender;
  loan?: NewLenderLoan;
  pending?: LenderDraft;
  onClose: () => void;
  onSaved: (lenderId: string) => void;
  onDraft?: (made: PendingEntity) => void;
  onEditDraft?: (edited: PendingEdit) => void;
}) {
  const t = useTranslations("lenders");
  const tf = useTranslations("transactions.lender");
  const tl = useTranslations("transactions.loan");
  const tp = useTranslations("transactions.other.partyForm");
  const ta = useTranslations("accounts.party.form");
  const { create, update, refreshLenders } = useLenderActions();
  const { lenders } = useLenders(true);
  // as typed before (a new one, or a picked one's changes), else as saved
  const [type, setType] = useState<BankLender>(lender?.type ?? preset ?? pending?.type ?? "bank");
  const [name, setName] = useState(pending?.name ?? lender?.name ?? "");
  const [branch, setBranch] = useState(pending?.branch ?? lender?.branch ?? "");
  const [pan, setPan] = useState(pending?.pan ?? lender?.pan ?? "");
  const [tried, setTried] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const tr = useTranslations("transactions.receipt.form");
  const to = useTranslations("transactions.other");
  const tol = useTranslations("transactions.other.loan");
  // a new one's two parts: its details, then (Next) its loan; copies of the loan, given back only with Save lender
  const [step, setStep] = useState<"details" | "terms">(loan?.atTerms ? "terms" : "details");
  const [credit, setCredit] = useState<LenderLoanDraft>(() => loan?.credit ?? emptyLenderLoan());
  const [debit, setDebit] = useState<SettleDraft>(() =>
    loan ? (loan.debit.adding ? loan.debit : { ...emptySettle(), adding: true }) : emptySettle(),
  );
  const [termsTried, setTermsTried] = useState(false);
  const loanOk =
    !loan || (loan.side === "credit" ? lenderLoanOk(credit, loan.day) : oldLoanOk(debit, loan.day));

  // what's wrong: the name is a must; an NBFC's PAN, when typed, as ABCDE1234F
  const noName = name.trim() === "";
  const badPan = type === "nbfc" && pan !== "" && !PAN_RE.test(pan);
  // a bank's branch is a must too (a bank has many)
  const noBranch = branch.trim() === "";
  const wrong = noName || badPan || noBranch;
  // the same new lender as the debit's, with the account of the loan the debit settles: red, why under it and Save
  const asTypedLender: PendingEntity = {
    entity: "lender",
    name: name.trim(),
    sub: branch.trim() || null,
    input: { kind: "lender", lender: { name: name.trim(), branch: branch.trim(), pan: "", type } },
    draft: null,
  };
  const sameDebitLoan =
    !!loan?.debitLoan &&
    loan.debitLoan.account !== "" &&
    credit.account.trim().toUpperCase() === loan.debitLoan.account &&
    sameNewLender(asTypedLender, loan.debitLoan.lender);

  // the debit's own (the credit's popup): said above Save, back on the lender's details with everything kept as typed
  // (its name and branch red until either is changed)
  const [refusedAs, setRefusedAs] = useState<string | null>(null);
  const asTyped = `${name.trim()}|${branch.trim()}`.toLowerCase();
  const nameSame = refusedAs !== null && asTyped === refusedAs;
  const refuse = () => {
    setFailed(to("errors.sameBoth"));
    setRefusedAs(asTyped);
    setStep("details");
  };
  // Save lender: added, or its details changed (its type stays as it was set)
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    setFailed(null);
    if (wrong) return;
    // a new one with its loan: Next to its Loan terms first, then Save lender once they're right
    if (loan && step === "details") return setStep("terms");
    if (loan) {
      setTermsTried(true);
      if (!loanOk || sameDebitLoan) return;
    }
    const details = { name: name.trim(), branch: branch.trim(), pan: type === "nbfc" ? pan : "" };
    // this name and branch another lender has: refused here
    const sameText = (a: string | null, b: string) =>
      (a ?? "").trim().toLowerCase() === b.toLowerCase();
    const clash = (lenders ?? []).some(
      (l) => l.id !== lender?.id && sameText(l.name, details.name) && sameText(l.branch, details.branch),
    );
    // a picked one's changes: handed back as typed, saved only with the entry
    if (onEditDraft && lender) {
      if (clash) return setFailed(t("duplicate"));
      onEditDraft({
        entity: "lender",
        name: details.name,
        sub: details.branch || null,
        input: { kind: "lender", lender: { id: lender.id, ...details } },
        draft: { type, ...details } satisfies LenderDraft,
      });
      return onClose();
    }
    // a new one: handed back, made only with the entry
    if (onDraft) {
      if (clash) {
        setStep("details");
        return setFailed(t("duplicate"));
      }
      const made: PendingEntity = {
        entity: "lender",
        name: details.name,
        sub: details.branch || null,
        input: { kind: "lender", lender: { ...details, type } },
        draft: { type, ...details } satisfies LenderDraft,
      };
      // (the debit's own: refused here, the fields starting again)
      if (same?.entity(made)) return refuse();
      if (loan)
        loan.onSave(
          loan.side === "credit"
            ? { credit: { ...credit, saved: true, before: null } }
            : { debit: { ...debit, adding: true, saved: true, before: null } },
        );
      onDraft(made);
      return onClose();
    }
    try {
      const saved = lender
        ? await update.mutateAsync({ id: lender.id, ...details })
        : await create.mutateAsync({ ...details, type });
      toast.success(ta(lender ? "toast.saved" : "toast.added", { name: lenderLabel(saved) }));
      refreshLenders();
      onSaved(saved.id);
      onClose();
    } catch (err) {
      const code = (err as { data?: { code?: string } })?.data?.code;
      setFailed(t(code === "CONFLICT" ? "duplicate" : "failed"));
    }
  }

  return (
    <Sheet popup open title={tp("lender")} closeLabel={t("close")} onClose={onClose}>
      <form onSubmit={(e) => void save(e)} noValidate className="flex min-h-0 flex-1 flex-col">
        {/* a new one's second part: Back to its details, then its loan */}
        {loan && step === "terms" && (
          <div className="@container flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 pb-5">
            <button
              type="button"
              onClick={() => setStep("details")}
              className="flex min-h-12 w-full items-center gap-1.5 border-b border-chestnut/15 text-left text-sm font-semibold"
            >
              <ChevronLeft className="size-5 shrink-0" aria-hidden />
              {tp("lender")}
            </button>
            <h3 className="pt-2 text-xs font-semibold uppercase tracking-[0.08em] opacity-60">
              {loan.side === "credit" ? tr("loanTermsHeading") : tol("add")}
            </h3>
            {loan.side === "credit" ? (
              <LenderLoanFields
                draft={credit}
                onChange={(patch) => setCredit((d) => ({ ...d, ...patch }))}
                tried={termsTried}
                from={loan.day}
                taken={sameDebitLoan}
                takenWhy={to("errors.sameLoan")}
              />
            ) : (
              <OldLoanFields
                draft={debit}
                onChange={(patch) => setDebit((d) => ({ ...d, ...patch }))}
                red={termsTried}
                day={loan.day}
              />
            )}
          </div>
        )}
        <div
          className={cn(
            "@container flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-5",
            loan && step === "terms" && "hidden",
          )}
        >
          <FieldRows>
            {/* Bank or NBFC, as buttons beside the label; set once, so a saved one only shows it (a new one's picked
                in Lender type before: not asked again) */}
            {(lender || !preset) && (
            <div className={fieldRow}>
              <span>{tl("lender")}</span>
              {lender ? (
                <span className="flex min-h-11 items-center text-base">
                  {tl(`lenders.${lender.type}`)}
                </span>
              ) : (
                <div role="radiogroup" aria-label={tl("lender")} className="flex flex-wrap gap-2">
                  {(["bank", "nbfc"] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      role="radio"
                      aria-checked={type === k}
                      onClick={() => {
                        // another type: the name starts again (a bank's comes from the list)
                        if (k !== type) setName("");
                        setType(k);
                      }}
                      className={chip(type === k)}
                    >
                      {tl(`lenders.${k}`)}
                    </button>
                  ))}
                </div>
              )}
            </div>
            )}

            {/* a bank: its name searched over every bank and picked from the list, then its branch (a must) from that
                bank's branches */}
            {type === "bank" && (
              <>
                <Field label={tf("name")} required error={tried && noName && ta("required")}>
                  <BankSearchList
                    value={name}
                    // (another bank: its branch picked again)
                    onChange={(v) => {
                      if (v !== name) setBranch("");
                      setName(v);
                    }}
                    invalid={(tried && noName) || nameSame}
                  />
                </Field>
                {!noName && (
                  <Field
                    label={tf("branchRequired")}
                    required
                    error={tried && noBranch && tf("branchMissing")}
                  >
                    <BranchSearchList
                      bank={name}
                      value={branch}
                      onChange={setBranch}
                      invalid={(tried && noBranch) || nameSame}
                    />
                  </Field>
                )}
              </>
            )}

            {/* an NBFC: its name typed (or spoken), and where it is */}
            {type === "nbfc" && (
              <div className="grid grid-cols-1 items-start gap-x-6 gap-y-3 @md:grid-cols-2">
                <Field label={tf("name")} required error={tried && noName && ta("required")}>
                  {
                    <MicField
                      beside
                      onText={(said) =>
                        setName(
                          lenderNameChars(name.trim() ? `${name.trim()} ${said}` : said).slice(
                            0,
                            MAX.name,
                          ),
                        )
                      }
                    >
                      <input
                        autoFocus
                        value={name}
                        maxLength={MAX.name}
                        placeholder={tf("namePlaceholder")}
                        onChange={(e) => setName(lenderNameChars(e.target.value))}
                        aria-invalid={(tried && noName) || nameSame || undefined}
                        className={input((tried && noName) || nameSame)}
                      />
                    </MicField>
                  }
                </Field>
                {/* the branch: a town's letters, space, - and . */}
                <Field label={tf("branchRequired")} required error={tried && noBranch && tf("branchTyped")}>
                  <MicField
                    beside
                    onText={(said) =>
                      setBranch(
                        placeChars(branch.trim() ? `${branch.trim()} ${said}` : said).slice(
                          0,
                          MAX.branch,
                        ),
                      )
                    }
                  >
                    <input
                      value={branch}
                      maxLength={MAX.branch}
                      onChange={(e) => setBranch(placeChars(e.target.value))}
                      aria-invalid={(tried && noBranch) || nameSame || undefined}
                      className={input((tried && noBranch) || nameSame)}
                    />
                  </MicField>
                </Field>
              </div>
            )}

            {/* an NBFC's PAN (a bank's isn't asked) */}
            {type === "nbfc" && (
              <div className="grid grid-cols-1 items-start gap-x-6 gap-y-3 @md:grid-cols-2">
                <Field label={tf("pan")} error={tried && badPan && tf("panBad")}>
                  <input
                    value={pan}
                    maxLength={MAX.pan}
                    autoCapitalize="characters"
                    placeholder="ABCDE1234F"
                    onChange={(e) => setPan(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
                    aria-invalid={(tried && badPan) || undefined}
                    className={cn(input(tried && badPan), "tabular uppercase")}
                  />
                </Field>
              </div>
            )}
          </FieldRows>
        </div>

        {/* Save lender, the one line saying what's wrong under it */}
        <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
          <SubmitButton busy={create.isPending || update.isPending}>
            {loan && step === "details" ? tp("next") : t("save")}
          </SubmitButton>
          {tried && wrong && <FieldMessage className="mt-0">{ta("errors.fill")}</FieldMessage>}
          {loan && step === "terms" && termsTried && sameDebitLoan && (
            <FieldMessage className="mt-0">{to("errors.sameLoan")}</FieldMessage>
          )}
          {loan && step === "terms" && termsTried && !loanOk && (
            <FieldMessage className="mt-0">
              {to(loan.side === "credit" ? "missing.loan" : "loan.missingOld")}
            </FieldMessage>
          )}
          {failed && <FieldMessage className="mt-0">{failed}</FieldMessage>}
        </footer>
      </form>
    </Sheet>
  );
}
