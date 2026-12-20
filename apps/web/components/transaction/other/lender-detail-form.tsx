"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { fieldClass, SubmitButton } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { MicField } from "~/components/ui/mic-button";
import { Sheet } from "~/components/ui/sheet";
import { Spinner } from "~/components/ui/icons/spinner";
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
import { type PendingEdit, type PendingEntity, type SameAsOther } from "./pending-entity";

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

export function LenderDetailForm({
  lenderId,
  type,
  pending,
  onClose,
  onSaved,
  onDraft,
  onEditDraft,
  same,
  inline = false,
  fixedName = false,
  typeFixed = false,
}: {
  // no "Who gave the loan" row: its type stays (a receipt's loan received from it)
  typeFixed?: boolean;
  // the name only shown, never changed (an edit of a loan received from it)
  fixedName?: boolean;
  // the credit's: never the debit's own (refused in the popup, its fields started again)
  same?: SameAsOther;
  // a picked one's details changed right under it (a loan received), Cancel and Save details on the right, as a picked
  // party's are; not a popup
  inline?: boolean;
  lenderId?: string;
  // a new one's Bank or NBFC, as picked in Lender type (its row isn't asked again)
  type?: BankLender;
  pending?: LenderDraft;
  onClose: () => void;
  onSaved: (lenderId: string) => void;
  onDraft?: (made: PendingEntity) => void;
  // a picked one's changes, handed back to be saved with the entry
  // (an edit of the entry: false when the change isn't wanted, the popup staying open)
  onEditDraft?: (edited: PendingEdit) => boolean | Promise<boolean>;
}) {
  const { lenders } = useLenders(true);
  const lender = lenderId ? lenders?.find((l) => l.id === lenderId) : null;
  if (lenderId && !lender) return null;
  return (
    <LenderDetailBody
      same={same}
      inline={inline}
      fixedName={fixedName}
      typeFixed={typeFixed}
      lender={lender ?? null}
      preset={type}
      pending={pending}
      onClose={onClose}
      onSaved={onSaved}
      onDraft={lenderId ? undefined : onDraft}
      onEditDraft={lenderId ? onEditDraft : undefined}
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
  same,
  inline,
  fixedName,
  typeFixed,
}: {
  same?: SameAsOther;
  inline: boolean;
  fixedName: boolean;
  typeFixed: boolean;
  lender: {
    id: string;
    type: BankLender;
    name: string;
    branch: string | null;
    pan: string | null;
  } | null;
  preset?: BankLender;
  pending?: LenderDraft;
  onClose: () => void;
  onSaved: (lenderId: string) => void;
  onDraft?: (made: PendingEntity) => void;
  // (an edit of the entry: false when the change isn't wanted, the popup staying open)
  onEditDraft?: (edited: PendingEdit) => boolean | Promise<boolean>;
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
  const to = useTranslations("transactions.other");
  const tc = useTranslations("transactions.chat");

  // what's wrong: the name is a must; an NBFC's PAN, when typed, as ABCDE1234F
  const noName = name.trim() === "";
  const badPan = type === "nbfc" && pan !== "" && !PAN_RE.test(pan);
  // the branch is a must (a bank's or an NBFC's)
  const noBranch = branch.trim() === "";
  const wrong = noName || badPan || noBranch;

  // the debit's own (the credit's popup): said above Save, back on the lender's details with everything kept as typed
  // (its name and branch red until either is changed)
  const [refusedAs, setRefusedAs] = useState<string | null>(null);
  const asTyped = `${name.trim()}|${branch.trim()}`.toLowerCase();
  const nameSame = refusedAs !== null && asTyped === refusedAs;
  const refuse = () => {
    setFailed(to("errors.sameBoth"));
    setRefusedAs(asTyped);
  };
  // Save lender: added, or its details changed (its type stays as it was set)
  async function save(e?: React.FormEvent) {
    e?.preventDefault();
    setTried(true);
    setFailed(null);
    if (wrong) return;
    const details = { name: name.trim(), branch: branch.trim(), pan: type === "nbfc" ? pan : "" };
    // this name and branch another lender has: refused here
    const sameText = (a: string | null, b: string) =>
      (a ?? "").trim().toLowerCase() === b.toLowerCase();
    const clash = (lenders ?? []).some(
      (l) =>
        l.id !== lender?.id && sameText(l.name, details.name) && sameText(l.branch, details.branch),
    );
    // a picked one's changes: handed back as typed, saved only with the entry
    if (onEditDraft && lender) {
      if (clash) return setFailed(t("duplicate"));
      const kept = await onEditDraft({
        entity: "lender",
        name: details.name,
        sub: details.branch || null,
        input: { kind: "lender", lender: { id: lender.id, ...details } },
        draft: { type, ...details } satisfies LenderDraft,
      });
      if (!kept) return;
      return onClose();
    }
    // a new one: handed back, made only with the entry
    if (onDraft) {
      if (clash) return setFailed(t("duplicate"));
      const made: PendingEntity = {
        entity: "lender",
        name: details.name,
        sub: details.branch || null,
        input: { kind: "lender", lender: { ...details, type } },
        draft: { type, ...details } satisfies LenderDraft,
      };
      // (the debit's own: refused here, the fields starting again)
      if (same?.entity(made)) return refuse();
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

  // the name only shown (an edit of a loan received from it)
  const shownName = (
    <div className={fieldRow}>
      <span>{tf("name")}</span>
      <span className="flex min-h-11 items-center text-base">{name}</span>
    </div>
  );
  // the four fields, in the popup or right under the picked one
  const fields = (
    <FieldRows>
      {/* Bank or NBFC, as buttons beside the label; set once, so a saved one only shows it (a new one's picked
                in Lender type before: not asked again) */}
      {!inline && !typeFixed && (lender || !preset) && (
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
                bank's branches, side by side from a medium width */}
      {type === "bank" && (
        // (from a medium width: the name on the left, its branch on the right, as an NBFC's)
        <div className="grid grid-cols-1 items-start gap-x-6 gap-y-3 @md:grid-cols-2">
          {fixedName ? (
            shownName
          ) : (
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
          )}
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
        </div>
      )}

      {/* an NBFC: its name typed (or spoken), and where it is */}
      {type === "nbfc" && (
        <div className="grid grid-cols-1 items-start gap-x-6 gap-y-3 @md:grid-cols-2">
          {fixedName ? (
            shownName
          ) : (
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
          )}
          {/* the branch: a town's letters, space, - and . */}
          <Field
            label={tf("branchRequired")}
            required
            error={tried && noBranch && tf("branchTyped")}
          >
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
  );
  const busy = create.isPending || update.isPending;

  // right under the picked one: the fields, then Cancel and Save details on the right, what's wrong under them (no form of its own:
  // it sits inside the entry's)
  if (inline) {
    return (
      <div className="@container flex flex-col gap-4">
        {fields}
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 rounded-control border border-chestnut/50 px-5 text-sm font-semibold hover:border-chestnut"
          >
            {tc("oldLoanCancel")}
          </button>
          <button
            type="button"
            data-recheck
            onClick={() => void save()}
            disabled={busy}
            aria-busy={busy}
            className="flex min-h-11 items-center justify-center gap-2 rounded-control bg-chestnut px-5 text-sm font-semibold text-ivory disabled:opacity-60"
          >
            {busy && <Spinner className="size-4" />} {ta("saveDetails")}
          </button>
        </div>
        {/* what's wrong, under the buttons on the right */}
        {tried && wrong && <FieldMessage className="mt-0 justify-end text-right">{ta("errors.fill")}</FieldMessage>}
        {failed && <FieldMessage className="mt-0 justify-end text-right">{failed}</FieldMessage>}
      </div>
    );
  }

  return (
    <Sheet popup open title={tp("lender")} closeLabel={t("close")} onClose={onClose}>
      <form onSubmit={(e) => void save(e)} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="@container flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-5">
          {fields}
        </div>

        {/* Save lender, the one line saying what's wrong under it */}
        <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
          <SubmitButton busy={busy}>{t("save")}</SubmitButton>
          {tried && wrong && <FieldMessage className="mt-0">{ta("errors.fill")}</FieldMessage>}
          {failed && <FieldMessage className="mt-0">{failed}</FieldMessage>}
        </footer>
      </form>
    </Sheet>
  );
}
