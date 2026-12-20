"use client";

import { MapPin, Plus, Search, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { fieldClass } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { Hint } from "~/components/ui/hint";
import { MicButton } from "~/components/ui/mic-button";
import { NumberInput } from "~/components/ui/number-input";
import { ADD_ON_IVORY, ICON_BUTTON, PICK_LIST, PICK_NEW, PICK_ROW, PICK_SEARCH, PICK_TWO_COLUMNS } from "~/components/ui/page-styles";
import { PickedCard } from "../shared/picked-card";
import { fieldRow } from "../shared/form-basics";
import { RequiredMark } from "~/components/ui/required-mark";
import { titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";
import { useBankBranches, useBankDirectory } from "~/providers/accounts";
import { useLenderActions, useLenders } from "~/providers/entities";
import type { RouterOutputs } from "@repo/trpc/client";

import { BANKS } from "../../account/bank/bank-list";
import { PickMenu } from "../../stock/pick-menu";

type Lender = RouterOutputs["accounts"]["lender"]["list"][number];
export type BankLender = "bank" | "nbfc";

const NAME_MAX = 150;
const BRANCH_MAX = 100;
const ACCOUNT_MAX = 30;
const PAN_RE = /^[A-Z]{5}\d{4}[A-Z]$/;
export const ACCOUNT_RE = /^[A-Z0-9/-]+$/;

// a bank or NBFC's loan as typed: the lender, one picked or a new one, and the loan's account there
export type LenderDraft = {
  picked: Lender | null;
  adding: boolean;
  name: string;
  branch: string;
  pan: string;
  account: string;
  emi: string;
  // step by step (a loan received): a new lender is named first (false), then shows as picked (true)
  named?: boolean;
};

export const emptyLender = (): LenderDraft => ({
  picked: null,
  adding: false,
  name: "",
  branch: "",
  pan: "",
  account: "",
  emi: "",
});

export const lenderLabel = (l: { name: string; branch: string | null }) =>
  [l.name, l.branch].filter(Boolean).join(" · ");

const panBad = (d: LenderDraft) => d.pan !== "" && !PAN_RE.test(d.pan);

// someone is named, and nothing typed for them is wrong
// (a bank's or NBFC's branch is a must too)
export const lenderChosen = (d: LenderDraft) =>
  d.picked !== null ||
  (d.adding && d.named !== false && d.name.trim() !== "" && d.branch.trim() !== "" && !panBad(d));

export const lenderOk = (d: LenderDraft) => lenderChosen(d) && ACCOUNT_RE.test(d.account);

// as the API takes it
export const lenderInput = (d: LenderDraft, type: BankLender) => ({
  lenderId: d.picked?.id ?? null,
  newLender: d.picked ? null : { name: d.name.trim(), branch: d.branch.trim(), type, pan: d.pan },
  loanAccountNumber: d.account,
  emiAmount: Number(d.emi) > 0 ? Number(d.emi) : null,
});

const input = (bad: boolean) =>
  `min-h-11 w-full min-w-0 px-3 text-base placeholder:text-chestnut/60 ${fieldClass(bad)}`;

// a bank's name, from the same list as our bank accounts; one the list doesn't have can be typed into its search
export function BankNamePick({
  value,
  onChange,
  invalid,
}: {
  value: string;
  onChange: (name: string) => void;
  invalid: boolean;
}) {
  const t = useTranslations("transactions.lender");
  const tf = useTranslations("accounts.party.form");
  const directory = useBankDirectory(false);
  const names: readonly string[] =
    directory.bankNames && directory.bankNames.length > 0 ? directory.bankNames : BANKS;
  return (
    <PickMenu
      label={t("name")}
      current={value || t("pickBank")}
      options={names.map((n) => ({ id: n, name: titleCase(n.toLowerCase()) }))}
      picked={names.find((n) => n.toLowerCase() === value.toLowerCase()) ?? ""}
      onPick={(n) => onChange(titleCase(n.toLowerCase()))}
      invalid={invalid}
      matchWidth
      searchable
      searchLabel={t("searchBank")}
      onTyped={(typed) => onChange(typed.slice(0, NAME_MAX))}
      typedLabel={(text) => tf("useTyped", { text })}
    />
  );
}

// what's picked from a search list, as a box filled chestnut (as a pick is) with a × at its end (as a date's) that
// takes it off
function PickedBox({
  value,
  clearLabel,
  onClear,
}: {
  value: string;
  clearLabel: string;
  onClear: () => void;
}) {
  return (
    <span className="relative block text-ivory">
      <span className="flex min-h-11 w-full items-center rounded-control bg-chestnut px-3 pr-11 text-base font-semibold">
        <span className="min-w-0 truncate">{value}</span>
      </span>
      <button
        type="button"
        onClick={onClear}
        aria-label={clearLabel}
        className={`${ICON_BUTTON} absolute right-1.5 top-1/2 size-8 -translate-y-1/2`}
      >
        <X className="size-4" aria-hidden />
      </button>
    </span>
  );
}

// a bank's name as a search over every bank, listed one to a line. Picked, it shows in a box with a × to take it off
export function BankSearchList({
  value,
  onChange,
  invalid,
}: {
  value: string;
  onChange: (name: string) => void;
  invalid: boolean;
}) {
  const t = useTranslations("transactions.lender");
  const directory = useBankDirectory(false);
  const [search, setSearch] = useState("");
  const names: readonly string[] =
    directory.bankNames && directory.bankNames.length > 0 ? directory.bankNames : BANKS;
  const needle = search.trim().toLowerCase();
  const shown = names.filter((n) => needle === "" || n.toLowerCase().includes(needle));

  // picked: its name in a box, its × going back to the search
  if (value.trim() !== "")
    return <PickedBox value={value} clearLabel={t("clearBank")} onClear={() => onChange("")} />;

  return (
    <div className="flex flex-col gap-2">
      {/* the search, its mic beside */}
      <label className={cn(PICK_SEARCH, fieldClass(invalid))}>
        <Search className="size-4 shrink-0" aria-hidden />
        <input
          type="search"
          value={search}
          maxLength={NAME_MAX}
          aria-label={t("searchBank")}
          placeholder={t("searchBank")}
          onChange={(e) => setSearch(e.target.value)}
          className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-chestnut/60"
        />
        <MicButton onText={setSearch} />
      </label>
      {/* every bank matching it, one to a line */}
      <div className={PICK_LIST}>
        {shown.map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => onChange(titleCase(n.toLowerCase()))}
            className={PICK_ROW}
          >
            <span className="min-w-0 flex-1 truncate font-semibold">
              {titleCase(n.toLowerCase())}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

// a bank's branch as a search right in the form (no dropdown): the branches the directory has for that bank, by
// branch or city, once two letters are typed, one to a line with its town on the right. Picked, it shows as a picked
// box with a × to take it off
export function BranchSearchList({
  bank,
  value,
  onChange,
  invalid,
}: {
  bank: string;
  value: string;
  onChange: (branch: string) => void;
  invalid: boolean;
}) {
  const t = useTranslations("transactions.lender");
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  // searched once typing pauses
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), 250);
    return () => clearTimeout(timer);
  }, [typed]);
  const found = useBankBranches(
    { bank, search },
    bank.trim() !== "" && search.length >= 2 && value === "",
  );
  // each branch once, by name, with its town
  const options = [
    ...new Map(
      (found.branches ?? []).map((b) => {
        const name = titleCase(b.branch.toLowerCase()).slice(0, BRANCH_MAX);
        return [name, { name, town: b.city ? titleCase(b.city.toLowerCase()) : null }] as const;
      }),
    ).values(),
  ];

  // picked: its name in a box, its × going back to the search
  if (value.trim() !== "")
    return <PickedBox value={value} clearLabel={t("clearBranch")} onClear={() => onChange("")} />;
  // searched and nothing found: the box in red, said under it as an error
  const none = search.length >= 2 && options.length === 0 && !found.fetching;

  return (
    <div className="flex flex-col gap-2">
      {/* the search, its mic beside */}
      <label className={cn(PICK_SEARCH, fieldClass(invalid || none))}>
        <Search className="size-4 shrink-0" aria-hidden />
        <input
          type="search"
          value={typed}
          maxLength={60}
          aria-label={t("searchBranch")}
          placeholder={t("searchBranch")}
          aria-invalid={invalid || none || undefined}
          onChange={(e) => setTyped(e.target.value)}
          className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-chestnut/60"
        />
        <MicButton onText={setTyped} />
      </label>
      {/* the branches matching it, one to a line */}
      <div className={PICK_LIST}>
        {search.length >= 2 &&
          options.map((o) => (
            <button
              key={o.name}
              type="button"
              onClick={() => onChange(o.name)}
              className={PICK_ROW}
            >
              <span className="min-w-0 flex-1 truncate font-semibold">{o.name}</span>
              {o.town && <span className="shrink-0 text-sm opacity-80">{o.town}</span>}
            </button>
          ))}
        {/* (too little typed yet: a hint, mustard after a bulb, as every hint is; none found: an error) */}
        {search.length < 2 && (
          <p className="px-1 py-2 text-sm">
            <Hint>{t("typeBranch")}</Hint>
          </p>
        )}
        {none && <FieldMessage className="mt-0 px-1">{t("noBranch")}</FieldMessage>}
      </div>
    </div>
  );
}

// a bank's branch, from the branches the directory has for it, searched as typed (by branch or city); one it doesn't
// list can be typed into the search and used as it is
export function BranchPick({
  bank,
  value,
  onChange,
  invalid,
}: {
  bank: string;
  value: string;
  onChange: (branch: string) => void;
  invalid: boolean;
}) {
  const t = useTranslations("transactions.lender");
  const tf = useTranslations("accounts.party.form");
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  // searched once typing pauses
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), 250);
    return () => clearTimeout(timer);
  }, [typed]);
  const found = useBankBranches({ bank, search }, bank.trim() !== "" && search.length >= 2);
  // each branch once, by name, with its town on the right
  const options = [
    ...new Map(
      (found.branches ?? []).map((b) => {
        const name = titleCase(b.branch.toLowerCase()).slice(0, BRANCH_MAX);
        return [
          name,
          { id: name, name, hint: b.city ? titleCase(b.city.toLowerCase()) : undefined },
        ] as const;
      }),
    ).values(),
  ];
  return (
    <PickMenu
      label={t("branchRequired")}
      current={value || t("pickBranch")}
      options={options}
      picked={options.find((o) => o.name.toLowerCase() === value.toLowerCase())?.id ?? ""}
      onPick={(name) => onChange(name)}
      invalid={invalid}
      matchWidth
      searchable
      searchLabel={t("searchBranch")}
      noMatch={search.length >= 2 ? t("noBranch") : t("typeBranch")}
      onSearch={setTyped}
      onTyped={(text) => onChange(text.slice(0, BRANCH_MAX))}
      typedLabel={(text) => tf("useTyped", { text })}
    />
  );
}

// a lender's details changed right where its loan is picked: only what a bank or NBFC has, and never its type
export function LenderEdit({
  lenderId,
  onSaved,
  onCancel,
  bankBranch = false,
}: {
  lenderId: string;
  onSaved: (lender: { name: string; branch: string | null }) => void;
  onCancel: () => void;
  // a bank's branch asked for and picked from its branches (a loan received)
  bankBranch?: boolean;
}) {
  const t = useTranslations("transactions.lender");
  const tc = useTranslations("transactions.chat");
  const tf = useTranslations("accounts.party.form");
  const { update, refreshLendersAndDues } = useLenderActions();
  const lenders = useLenders(true);
  const lender = lenders.lenders?.find((l) => l.id === lenderId);
  const [edits, setEdits] = useState<{ name?: string; branch?: string; pan?: string }>({});
  const [failed, setFailed] = useState(false);
  const [tried, setTried] = useState(false);
  if (!lender) return null;
  const name = edits.name ?? lender.name;
  const branch = edits.branch ?? lender.branch ?? "";
  const pan = edits.pan ?? lender.pan ?? "";
  const panWrong = pan !== "" && !PAN_RE.test(pan);
  const needsBranch = bankBranch && lender.type === "bank";
  // (a branch is a must, a bank's or an NBFC's)
  const noBranch = tried && branch.trim() === "";

  async function save() {
    setTried(true);
    if (name.trim() === "" || panWrong || branch.trim() === "") return;
    setFailed(false);
    try {
      const saved = await update.mutateAsync({
        id: lenderId,
        name: name.trim(),
        branch: branch.trim(),
        pan,
      });
      refreshLendersAndDues();
      onSaved(saved);
    } catch {
      setFailed(true);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        <label className={fieldRow}>
          <span>
            {t("name")}
            <RequiredMark />
          </span>
          {lender.type === "bank" ? (
            <BankNamePick
              value={name}
              // (another bank: its branch picked again, where it's asked for)
              onChange={(v) =>
                setEdits((e) => ({
                  ...e,
                  name: v,
                  ...(needsBranch && v !== name ? { branch: "" } : {}),
                }))
              }
              invalid={name.trim() === ""}
            />
          ) : (
            <input
              value={name}
              maxLength={NAME_MAX}
              onChange={(e) => setEdits((all) => ({ ...all, name: e.target.value }))}
              aria-invalid={name.trim() === "" || undefined}
              className={input(name.trim() === "")}
            />
          )}
        </label>
        <label className={fieldRow}>
          {needsBranch ? (
            <>
              <span>
                {t("branchRequired")}
                <RequiredMark />
              </span>
              <BranchPick
                bank={name}
                value={branch}
                onChange={(v) => setEdits((all) => ({ ...all, branch: v }))}
                invalid={noBranch}
              />
            </>
          ) : (
            <>
              {/* (a loan received: an NBFC's is where it is, as when it's added) */}
              <span>
                {t("branchRequired")}
                <RequiredMark />
              </span>
              <input
                value={branch}
                maxLength={BRANCH_MAX}
                onChange={(e) => setEdits((all) => ({ ...all, branch: e.target.value }))}
                aria-invalid={noBranch || undefined}
                className={input(noBranch)}
              />
            </>
          )}
        </label>
      </div>
      {lender.type === "nbfc" && (
        <div className="grid gap-x-6 sm:grid-cols-2">
          <label className={fieldRow}>
            <span>{t("pan")}</span>
            <input
              value={pan}
              maxLength={10}
              placeholder="ABCDE1234F"
              onChange={(e) =>
                setEdits((all) => ({
                  ...all,
                  pan: e.target.value.replace(/[^0-9a-z]/gi, "").toUpperCase(),
                }))
              }
              aria-invalid={panWrong || undefined}
              className={cn(input(panWrong && pan.length === 10), "tabular uppercase")}
            />
          </label>
        </div>
      )}
      {failed && <FieldMessage className="mt-0">{t("saveFailed")}</FieldMessage>}
      {noBranch && (
        <FieldMessage className="mt-0">{t(needsBranch ? "branchMissing" : "branchTyped")}</FieldMessage>
      )}
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
        <button
          type="button"
          onClick={onCancel}
          className="min-h-11 rounded-control border border-chestnut/50 px-5 text-sm font-semibold hover:border-chestnut"
        >
          {tc("oldLoanCancel")}
        </button>
        <button
          type="button"
          data-recheck

          onClick={() => void save()}
          disabled={update.isPending}
          className="min-h-11 rounded-control bg-chestnut px-5 text-sm font-semibold text-ivory disabled:opacity-60"
        >
          {tf("saveDetails")}
        </button>
      </div>
    </div>
  );
}

// the loan's account number there: capitals, digits, / and - only
export function AccountField({
  value,
  onChange,
  invalid,
  error = null,
}: {
  value: string;
  onChange: (account: string) => void;
  invalid: boolean;
  // why it's red, under the box (one of the lender's loans has it)
  error?: string | null;
}) {
  const t = useTranslations("transactions.lender");
  return (
    <label className={fieldRow}>
      <span>
        {t("account")}
        <RequiredMark />
      </span>
      <input
        value={value}
        maxLength={ACCOUNT_MAX}
        autoCapitalize="characters"
        onChange={(e) => onChange(e.target.value.toUpperCase().replace(/[^A-Z0-9/-]/g, ""))}
        aria-invalid={invalid || undefined}
        className={cn(input(invalid), "tabular uppercase")}
      />
      {error && <FieldMessage className="mt-0">{error}</FieldMessage>}
    </label>
  );
}

// a new bank lender, step by step: its name (from the bank list, or typed), then once it's picked its branch beside it,
// then Save adds it as a lender (it then shows as picked); a branch already added is picked instead. Save with one
// missing marks it red with a line under the button
function NewBankLender({
  draft,
  onChange,
  onSaved,
  onCancel,
  oneColumn = false,
}: {
  // one field to a row (a narrow popup)
  oneColumn?: boolean;
  draft: LenderDraft;
  onChange: (patch: Partial<LenderDraft>) => void;
  onSaved: (lender: Lender) => void;
  // back to the search, nothing added
  onCancel: () => void;
}) {
  const t = useTranslations("transactions.lender");
  const { create, refreshLenders } = useLenderActions();
  const lenders = useLenders(false);
  const [tried, setTried] = useState(false);
  const [failed, setFailed] = useState(false);
  const noName = tried && draft.name.trim() === "";
  // the branch is asked for too (a bank has many)
  const noBranch = tried && draft.branch.trim() === "";
  // this branch of the bank already added: Save picks it instead of adding it again
  const same = (a: string | null | undefined, b: string) =>
    (a ?? "").trim().toLowerCase() === b.trim().toLowerCase();
  const existing = (lenders.lenders ?? []).find(
    (l) => l.type === "bank" && same(l.name, draft.name) && same(l.branch, draft.branch),
  );

  async function save() {
    setTried(true);
    if (draft.name.trim() === "" || draft.branch.trim() === "") return;
    if (existing) return onSaved(existing);
    setFailed(false);
    try {
      const saved = await create.mutateAsync({
        name: draft.name.trim(),
        branch: draft.branch.trim(),
        type: "bank",
        pan: "",
      });
      refreshLenders();
      onSaved(saved);
    } catch {
      setFailed(true);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className={cn("grid gap-x-6 gap-y-3", !oneColumn && "sm:grid-cols-2")}>
        <label className={fieldRow}>
          <span>
            {t("name")}
            <RequiredMark />
          </span>
          {/* (another bank: its branch picked again) */}
          <BankNamePick
            value={draft.name}
            onChange={(name) => onChange(name === draft.name ? { name } : { name, branch: "" })}
            invalid={noName}
          />
        </label>
        {/* the branch, once the bank is picked */}
        {draft.name.trim() !== "" && (
          <label className={fieldRow}>
            <span>
              {t("branchRequired")}
              <RequiredMark />
            </span>
            <BranchPick
              bank={draft.name}
              value={draft.branch}
              onChange={(branch) => onChange({ branch })}
              invalid={noBranch}
            />
          </label>
        )}
      </div>
      <div className="flex flex-col items-end gap-1.5">
        {/* Cancel, then Save */}
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-11 w-full rounded-control border border-chestnut/50 px-5 text-sm font-semibold hover:border-chestnut sm:w-auto"
          >
            {t("cancel")}
          </button>
          <button
            type="button"
            data-recheck
            onClick={() => void save()}
            aria-busy={create.isPending}
            className="min-h-11 w-full rounded-control bg-chestnut px-5 text-sm font-semibold text-ivory aria-busy:opacity-80 sm:w-auto"
          >
            {t("save")}
          </button>
        </div>
        {noName && <FieldMessage className="mt-0">{t("nameMissing")}</FieldMessage>}
        {!noName && noBranch && <FieldMessage className="mt-0">{t("branchMissing")}</FieldMessage>}
        {failed && <FieldMessage className="mt-0">{t("saveFailed")}</FieldMessage>}
      </div>
    </div>
  );
}

// a new NBFC lender, step by step: its name on the left, where it is (optional, kept as its branch) on the right, its
// PAN (optional) under them, as Edit details has them; then Save adds it as a lender (it then shows as picked); one already added with this name and place is picked instead.
// Save with no name marks it red with a line under the button
function NewNbfcLender({
  draft,
  onChange,
  onSaved,
  onCancel,
  oneColumn = false,
}: {
  // one field to a row (a narrow popup)
  oneColumn?: boolean;
  draft: LenderDraft;
  onChange: (patch: Partial<LenderDraft>) => void;
  onSaved: (lender: Lender) => void;
  // back to the search, nothing added
  onCancel: () => void;
}) {
  const t = useTranslations("transactions.lender");
  const { create, refreshLenders } = useLenderActions();
  const lenders = useLenders(false);
  const [tried, setTried] = useState(false);
  const [failed, setFailed] = useState(false);
  const noName = tried && draft.name.trim() === "";
  // its branch, a must
  const noBranch = tried && draft.branch.trim() === "";
  // its PAN, when typed, in the shape a PAN has
  const noPan = panBad(draft) && (tried || draft.pan.length === 10);
  const same = (a: string | null | undefined, b: string) =>
    (a ?? "").trim().toLowerCase() === b.trim().toLowerCase();
  const existing = (lenders.lenders ?? []).find(
    (l) => l.type === "nbfc" && same(l.name, draft.name) && same(l.branch, draft.branch),
  );

  async function save() {
    setTried(true);
    if (draft.name.trim() === "" || draft.branch.trim() === "" || panBad(draft)) return;
    if (existing) return onSaved(existing);
    setFailed(false);
    try {
      const saved = await create.mutateAsync({
        name: draft.name.trim(),
        branch: draft.branch.trim(),
        type: "nbfc",
        pan: draft.pan,
      });
      refreshLenders();
      onSaved(saved);
    } catch {
      setFailed(true);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className={cn("grid gap-x-6 gap-y-3", !oneColumn && "sm:grid-cols-2")}>
        <label className={fieldRow}>
          <span>
            {t("name")}
            <RequiredMark />
          </span>
          <input
            autoFocus
            value={draft.name}
            maxLength={NAME_MAX}
            onChange={(e) => onChange({ name: e.target.value })}
            placeholder={t("namePlaceholder")}
            aria-invalid={noName || undefined}
            className={input(noName)}
          />
        </label>
        <label className={fieldRow}>
          <span>
            {t("branchRequired")}
            <RequiredMark />
          </span>
          <input
            value={draft.branch}
            maxLength={BRANCH_MAX}
            onChange={(e) => onChange({ branch: e.target.value })}
            aria-invalid={noBranch || undefined}
            className={input(noBranch)}
          />
        </label>
        {/* its PAN (optional), as Edit details has it */}
        <label className={fieldRow}>
          <span>{t("pan")}</span>
          <input
            value={draft.pan}
            maxLength={10}
            placeholder="ABCDE1234F"
            onChange={(e) =>
              onChange({ pan: e.target.value.replace(/[^0-9a-z]/gi, "").toUpperCase() })
            }
            aria-invalid={noPan || undefined}
            className={cn(input(noPan), "tabular uppercase")}
          />
        </label>
      </div>
      <div className="flex flex-col items-end gap-1.5">
        {/* Cancel, then Save */}
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-11 w-full rounded-control border border-chestnut/50 px-5 text-sm font-semibold hover:border-chestnut sm:w-auto"
          >
            {t("cancel")}
          </button>
          <button
            type="button"
            data-recheck
            onClick={() => void save()}
            aria-busy={create.isPending}
            className="min-h-11 w-full rounded-control bg-chestnut px-5 text-sm font-semibold text-ivory aria-busy:opacity-80 sm:w-auto"
          >
            {t("save")}
          </button>
        </div>
        {noName && <FieldMessage className="mt-0">{t("nbfcNameMissing")}</FieldMessage>}
        {!noName && noBranch && <FieldMessage className="mt-0">{t("branchTyped")}</FieldMessage>}
        {!noName && !noBranch && tried && panBad(draft) && (
          <FieldMessage className="mt-0">{t("panBad")}</FieldMessage>
        )}
        {failed && <FieldMessage className="mt-0">{t("saveFailed")}</FieldMessage>}
      </div>
    </div>
  );
}

// the lender of a bank or NBFC loan, searched and picked like anyone else on a form, or added with only its name and
// branch (and an NBFC's PAN): no phone, email, short name or address. Then the loan's account there
export function LenderFields({
  type,
  draft,
  onChange,
  tried,
  stepwise = false,
  locked = false,
  oneColumn = false,
}: {
  // one field to a row, the lenders found in one column (the Dues page's + Old due popup)
  oneColumn?: boolean;
  type: BankLender;
  draft: LenderDraft;
  onChange: (patch: Partial<LenderDraft>) => void;
  tried: boolean;
  // a loan received: a new lender asks only its name, then shows as picked (a bank once picked from the list, an
  // NBFC once its name stops being typed), with Edit details for its branch (and PAN); the loan's account number and
  // EMI come only once there's a lender. A picked lender's Edit details changes it right here
  stepwise?: boolean;
  // an edit (History): the lender stays, only the loan's account and EMI change
  locked?: boolean;
}) {
  const t = useTranslations("transactions.lender");
  const lenders = useLenders(false);
  const [search, setSearch] = useState("");
  // step by step: the picked lender's details being changed, or the new lender's being typed again
  const [editingPicked, setEditingPicked] = useState(false);
  const [editingNew, setEditingNew] = useState(false);
  const naming = stepwise && draft.adding && !draft.picked && draft.named === false;
  const needle = search.trim().toLowerCase();
  const shown = (lenders.lenders ?? []).filter(
    (l) => l.type === type && (needle === "" || lenderLabel(l).toLowerCase().includes(needle)),
  );
  const noName = tried && draft.adding && draft.name.trim() === "";
  const noAccount = tried && !ACCOUNT_RE.test(draft.account);

  // who: picked, being added ("New lender"), or being searched for
  const whoPart = draft.picked ? (
    // as a picked party shows: the name, then the branch under it with its pin
    <PickedCard
      onEdit={stepwise ? () => setEditingPicked((on) => !on) : undefined}
      onChange={
        locked
          ? undefined
          : () => {
              setEditingPicked(false);
              onChange({ picked: null });
            }
      }
    >
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="min-w-0 truncate font-heading text-base font-bold">
          {draft.picked.name}
        </span>
        {draft.picked.branch && (
          <span className="flex items-center gap-1 text-xs">
            <MapPin className="size-3.5 shrink-0" aria-hidden />
            <span className="min-w-0 truncate">{draft.picked.branch}</span>
          </span>
        )}
      </span>
    </PickedCard>
  ) : stepwise && draft.adding && draft.named ? (
    // a new lender, named: shown as a picked one, Edit details opening its name, branch (and PAN) again
    <PickedCard
      onEdit={() => setEditingNew((on) => !on)}
      onChange={() => {
        setEditingNew(false);
        onChange({ adding: false, named: false, name: "", branch: "", pan: "" });
      }}
    >
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="min-w-0 truncate font-heading text-base font-bold">{draft.name}</span>
        {draft.branch && (
          <span className="flex items-center gap-1 text-xs">
            <MapPin className="size-3.5 shrink-0" aria-hidden />
            <span className="min-w-0 truncate">{draft.branch}</span>
          </span>
        )}
      </span>
    </PickedCard>
  ) : draft.adding ? (
    <PickedCard
      oneLine
      onChange={() =>
        onChange({
          adding: false,
          name: "",
          branch: "",
          pan: "",
          ...(stepwise ? { named: false } : {}),
        })
      }
    >
      <span className="min-w-0 flex-1 truncate font-semibold">{t("new")}</span>
    </PickedCard>
  ) : (
    <div className="flex flex-col gap-2">
      {/* step by step: Lender over the search and the list */}
      {stepwise && (
        <h3 className="text-xs font-semibold uppercase tracking-[0.08em] opacity-60">
          {t("heading")}
        </h3>
      )}
      <label className={cn(PICK_SEARCH, fieldClass(tried))}>
        <Search className="size-4 shrink-0" aria-hidden />
        <input
          type="search"
          value={search}
          maxLength={60}
          aria-label={t("search")}
          placeholder={t("search")}
          onChange={(e) => setSearch(e.target.value)}
          className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-chestnut/60"
        />
        <MicButton onText={setSearch} />
      </label>
      <div className={cn(PICK_LIST, !oneColumn && PICK_TWO_COLUMNS)}>
        {shown.map((l) => (
          <button
            key={l.id}
            type="button"
            onClick={() => onChange({ picked: l })}
            className={PICK_ROW}
          >
            <span className="min-w-0 flex-1 truncate font-semibold">{lenderLabel(l)}</span>
          </button>
        ))}
        {shown.length === 0 && !lenders.loading && (
          <p className="col-span-full px-1 py-2 text-sm">{t("none")}</p>
        )}
        <div className={PICK_NEW}>
          <button
            type="button"
            onClick={() =>
              onChange({ adding: true, name: search.trim(), ...(stepwise ? { named: false } : {}) })
            }
            className={ADD_ON_IVORY}
          >
            <Plus className="size-4" aria-hidden /> {t("new")}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      {whoPart}

      {/* a picked lender's details, changed right here (step by step) */}
      {stepwise && draft.picked && editingPicked && (
        <LenderEdit
          bankBranch
          lenderId={draft.picked.id}
          onCancel={() => setEditingPicked(false)}
          onSaved={(saved) => {
            setEditingPicked(false);
            onChange({ picked: { ...draft.picked!, name: saved.name, branch: saved.branch } });
          }}
        />
      )}

      {/* a new bank (step by step): its name and branch, then Save adds it and it shows as picked */}
      {naming && type === "bank" && (
        <NewBankLender
          oneColumn={oneColumn}
          draft={draft}
          onChange={onChange}
          onCancel={() => onChange({ adding: false, named: false, name: "", branch: "", pan: "" })}
          onSaved={(saved) =>
            onChange({
              picked: saved,
              adding: false,
              named: undefined,
              name: "",
              branch: "",
              pan: "",
            })
          }
        />
      )}

      {/* a new NBFC (step by step): its name and where it is, then Save adds it and it shows as picked */}
      {naming && type === "nbfc" && (
        <NewNbfcLender
          oneColumn={oneColumn}
          draft={draft}
          onChange={onChange}
          onCancel={() => onChange({ adding: false, named: false, name: "", branch: "", pan: "" })}
          onSaved={(saved) =>
            onChange({
              picked: saved,
              adding: false,
              named: undefined,
              name: "",
              branch: "",
              pan: "",
            })
          }
        />
      )}

      {/* a new lender: its name and branch (an NBFC's PAN too); step by step, only from its Edit details, closed by
          Done */}
      {draft.adding && !draft.picked && (!stepwise || (draft.named && editingNew)) && (
        <div className="flex flex-col gap-3">
          <div className={cn("grid gap-x-6 gap-y-3", !oneColumn && "sm:grid-cols-2")}>
            <label className={fieldRow}>
              <span>
                {t("name")}
                <RequiredMark />
              </span>
              {type === "bank" ? (
                <BankNamePick
                  value={draft.name}
                  onChange={(name) => onChange({ name })}
                  invalid={noName}
                />
              ) : (
                <input
                  autoFocus
                  value={draft.name}
                  maxLength={NAME_MAX}
                  onChange={(e) => onChange({ name: e.target.value })}
                  placeholder={t("namePlaceholder")}
                  aria-invalid={noName || undefined}
                  className={input(noName)}
                />
              )}
            </label>
            <label className={fieldRow}>
              <span>
                {t("branchRequired")}
                <RequiredMark />
              </span>
              <input
                value={draft.branch}
                maxLength={BRANCH_MAX}
                onChange={(e) => onChange({ branch: e.target.value })}
                aria-invalid={(tried && draft.branch.trim() === "") || undefined}
                className={input(tried && draft.branch.trim() === "")}
              />
            </label>
          </div>
          {type === "nbfc" && (
            <div className={cn("grid gap-x-6", !oneColumn && "sm:grid-cols-2")}>
              <label className={fieldRow}>
                <span>{t("pan")}</span>
                <input
                  value={draft.pan}
                  maxLength={10}
                  placeholder="ABCDE1234F"
                  onChange={(e) =>
                    onChange({ pan: e.target.value.replace(/[^0-9a-z]/gi, "").toUpperCase() })
                  }
                  aria-invalid={panBad(draft) || undefined}
                  className={cn(
                    input(panBad(draft) && (tried || draft.pan.length === 10)),
                    "tabular uppercase",
                  )}
                />
              </label>
            </div>
          )}
          {stepwise && (
            <div className="flex flex-col sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() =>
                  draft.name.trim() !== "" && draft.branch.trim() !== "" && !panBad(draft) && setEditingNew(false)
                }
                className="min-h-11 w-full rounded-control bg-chestnut px-5 text-sm font-semibold text-ivory sm:w-auto"
              >
                {t("done")}
              </button>
            </div>
          )}
        </div>
      )}

      {/* the loan's account number, then the EMI under it, once it's known who (step by step: no EMI, it's in the
          loan's terms) */}
      {(draft.picked || (draft.adding && (!stepwise || draft.named))) && (
        <div className={cn("grid gap-x-6 gap-y-3", !oneColumn && "sm:grid-cols-2 sm:*:col-start-1")}>
          <AccountField
            value={draft.account}
            onChange={(account) => onChange({ account })}
            invalid={noAccount}
          />
          {!stepwise && (
            <label className={fieldRow}>
              <span>{t("emi")}</span>
              <NumberInput
                value={draft.emi}
                onChange={(emi) => onChange({ emi })}
                decimals={2}
                maxDigits={13}
                placeholder="0"
                className={cn(input(false), "tabular")}
              />
            </label>
          )}
        </div>
      )}
    </div>
  );
}
