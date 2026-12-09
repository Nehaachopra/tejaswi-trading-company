"use client";

import { Lock, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";

import { ADD_ON_IVORY, ICON_BUTTON } from "~/components/ui/page-styles";
import { fieldClass } from "~/components/ui/card-form";
import { Spinner } from "~/components/ui/icons/spinner";
import { nameChars, titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";
import { useBankBranches, useBankDirectory, useIfsc } from "~/providers/accounts";
import {
  appOfUpi,
  lengthFits,
  lengthsFor,
  type RouterOutputs,
  upiProblem,
} from "@repo/trpc/client";

import { PickMenu } from "../../stock/pick-menu";
import { BANKS } from "./bank-list";
import { BranchSearch } from "./branch-search";
import { Field } from "../party/party-fields";
import { Hint } from "~/components/ui/hint";
import { Switch } from "~/components/ui/switch";
import { fieldRow } from "../../transaction/shared/form-basics";

export type BankAccount = RouterOutputs["accounts"]["bank"]["get"];

const TYPES = ["savings", "current", "cash_credit", "overdraft"] as const;
type AccountType = (typeof TYPES)[number];

const APPS = ["phonepe", "gpay", "paytm", "bhim", "amazon_pay", "other"] as const;
type Provider = (typeof APPS)[number];

// lengths follow bank_details: holder 255, bank and branch 100, account number 9 to 18 digits, IFSC 11, UPI 255;
// at most 10 UPI IDs
const HOLDER_MAX = 255;
const NAME_MAX = 100;
const UPI_MAX = 255;
const UPI_COUNT = 10;
const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const ACCOUNT = /^\d{9,18}$/;
// the bank picked as "Other", typed by hand
const OTHER = "__other";

// `isDefault`: the one a QR offers first (none marked: the first)
type UpiDraft = { key: string; upiId: string; provider: Provider | null; isDefault: boolean };

// a bank account as typed. With an IFSC the directory names the bank and branch (and they're locked); without
// one the bank is picked from the list (or typed, as Other) and the branch typed. The account number is typed
// twice when it's new or changed
export type BankDraft = {
  ifscCode: string;
  bankName: string;
  bankOther: boolean;
  branchName: string;
  accountNumber: string;
  accountNumberAgain: string;
  savedAccountNumber: string | null;
  accountHolderName: string;
  accountType: AccountType | null;
  upiIds: UpiDraft[];
};

let keys = 0;
const newKey = () => `upi-${++keys}`;

export const emptyDraft = (): BankDraft => ({
  ifscCode: "",
  bankName: "",
  bankOther: false,
  branchName: "",
  accountNumber: "",
  accountNumberAgain: "",
  savedAccountNumber: null,
  accountHolderName: "",
  accountType: null,
  upiIds: [],
});

// the saved account as a draft; names are stored in lowercase and read with capitals
export const draftFrom = (b: BankAccount): BankDraft => {
  const bankName = titleCase(b.bankName);
  return {
    ifscCode: b.ifscCode ?? "",
    bankName,
    bankOther: !b.ifscCode && !BANKS.some((n) => n.toLowerCase() === b.bankName),
    branchName: titleCase(b.branchName),
    accountNumber: b.accountNumber,
    accountNumberAgain: "",
    savedAccountNumber: b.accountNumber,
    accountHolderName: titleCase(b.accountHolderName),
    accountType: b.accountType,
    // in the order they were added, the default marked where it is
    upiIds: [...b.upiIds]
      .sort((x, y) => x.order - y.order)
      .map((u) => ({ key: newKey(), upiId: u.upiId, provider: u.provider, isDefault: u.isDefault })),
  };
};

// the account number has to be typed twice when it's new or has changed
const needsAgain = (d: BankDraft) => d.accountNumber !== d.savedAccountNumber;

// what's missing or wrong, field by field (blank UPI rows are left out)
export function draftProblems(d: BankDraft) {
  const upis = d.upiIds.filter((u) => u.upiId.trim() !== "");
  const ids = upis.map((u) => u.upiId.trim().toLowerCase());
  return {
    ifscCode: d.ifscCode !== "" && !IFSC.test(d.ifscCode),
    bankName: d.bankName.trim() === "",
    branchName: d.branchName.trim() === "",
    // 9 to 18 digits, and a length the bank uses when it keeps to fixed ones
    accountNumber:
      !ACCOUNT.test(d.accountNumber) ||
      (d.bankName.trim() !== "" && !lengthFits(d.bankName, d.accountNumber)),
    accountNumberAgain: needsAgain(d) && d.accountNumberAgain !== d.accountNumber,
    accountHolderName: d.accountHolderName.trim() === "",
    accountType: d.accountType === null,
    // each one name@handle, with a handle its app gives out, and listed once
    upiIds:
      upis.some((u) => u.provider === null || upiProblem(u.upiId, u.provider) !== null) ||
      new Set(ids).size !== ids.length,
  };
}

export const draftOk = (d: BankDraft) => Object.values(draftProblems(d)).every((bad) => !bad);

// the draft as the API takes it
export function draftInput(d: BankDraft) {
  const upis = d.upiIds.filter((u) => u.upiId.trim() !== "");
  return {
    details: {
      bankName: d.bankName.trim(),
      accountHolderName: d.accountHolderName.trim(),
      branchName: d.branchName.trim(),
      accountNumber: d.accountNumber,
      ifscCode: d.ifscCode,
      accountType: d.accountType!,
      upiIds: upis.map((u) => ({ upiId: u.upiId.trim(), provider: u.provider! })),
      // the one marked default, or else the first
      defaultUpi: Math.max(0, upis.findIndex((u) => u.isDefault)),
    },
  };
}

const input = (bad: boolean) =>
  `min-h-11 w-full min-w-0 px-3 text-base placeholder:text-chestnut/60 ${fieldClass(bad)}`;

// a locked value, filled in from the IFSC: tinted, so it reads apart from the fields that can be typed in
const locked =
  "flex min-h-11 w-full min-w-0 items-center gap-2 rounded-control border border-chestnut/25 bg-chestnut/[0.1] px-3 text-base";

// the bank and branch behind an IFSC, from our branch directory (loaded from Razorpay's open dataset)
type Lookup =
  { state: "idle" | "looking" | "missing" } | { state: "found"; bank: string; branch: string };

// whether a UPI ID is the default, as a switch: label left of it in rows, above it otherwise
function DefaultRow({ rows, label, on, onFlip }: { rows: boolean; label: string; on: boolean; onFlip: (on: boolean) => void }) {
  const id = useId();
  return (
    <div className={rows ? fieldRow : "flex flex-col gap-2.5"}>
      <span id={id} className={rows ? undefined : "text-sm"}>
        {label}
      </span>
      <span className="flex min-h-11 items-center">
        <Switch on={on} onFlip={onFlip} labelledBy={id} />
      </span>
    </div>
  );
}

// a field and its label: left of the box in rows (the edit popup), above it otherwise
function Box({ rows, label, children }: { rows: boolean; label: string; children: React.ReactNode }) {
  return rows ? (
    <Field label={label}>
      <div className="flex flex-col gap-2.5">{children}</div>
    </Field>
  ) : (
    <label className="flex flex-col gap-2.5">
      <span className="text-sm">{label}</span>
      {children}
    </label>
  );
}

// the fields: IFSC (optional) first, which fills in and locks the bank and branch; without it, the bank from the
// list and the branch typed. Then the account number (twice when new or changed), holder, type and UPI IDs with
// their apps; its opening balance is set on the Opening balances page
export function BankFields({
  draft,
  onChange,
  tried,
  rows = false,
  part,
}: {
  draft: BankDraft;
  onChange: (patch: Partial<BankDraft>) => void;
  tried: boolean;
  // each label left of its box (inside FieldRows: the edit popup), not above it
  rows?: boolean;
  // one part on its own, as a step (the edit popup): the IFSC, bank and branch; the account number, holder and type;
  // or the UPI IDs
  part?: "bank" | "account" | "upi";
}) {
  const t = useTranslations("accounts.bank.form");
  const bad = draftProblems(draft);
  const show = (field: keyof typeof bad) => tried && bad[field];
  const [lookup, setLookup] = useState<Lookup>({ state: "idle" });
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const fromIfsc = lookup.state === "found";

  // look the IFSC up in our branch directory once it's complete; what it names is the bank and branch
  const ifscValid = IFSC.test(draft.ifscCode);
  const named = useIfsc(draft.ifscCode, ifscValid);
  useEffect(() => {
    if (!ifscValid) return setLookup({ state: "idle" });
    if (named.fetching && !named.branch) return setLookup({ state: "looking" });
    if (named.loadFailed || named.branch === null) return setLookup({ state: "missing" });
    if (!named.branch) return;
    // the directory writes branches in capitals ("BANGALORE"): read as "Bangalore"
    const bank = titleCase(named.branch.bank.toLowerCase()).slice(0, NAME_MAX);
    const branch = titleCase(named.branch.branch.toLowerCase()).slice(0, NAME_MAX);
    setLookup({ state: "found", bank, branch });
    onChangeRef.current({ bankName: bank, branchName: branch, bankOther: false });
  }, [ifscValid, named.branch, named.fetching, named.loadFailed]);

  const setUpi = (key: string, patch: Partial<UpiDraft>) =>
    onChange({ upiIds: draft.upiIds.map((u) => (u.key === key ? { ...u, ...patch } : u)) });
  // the banks from the branch directory (the built-in list until it has loaded, or if it's empty)
  const directory = useBankDirectory();
  const bankNames: readonly string[] =
    directory.bankNames && directory.bankNames.length > 0 ? directory.bankNames : BANKS;
  const listed = bankNames.find((n) => n.toLowerCase() === draft.bankName.trim().toLowerCase());

  // no IFSC yet, but a listed bank and its branch: the directory's branch of that name gives the IFSC (when exactly
  // one has it, or one of them is in the town of that name), which then locks the bank and branch. Once per bank and branch, so an IFSC cleared by hand stays
  // cleared
  // (looked up once typing pauses)
  const [branchTyped, setBranchTyped] = useState(draft.branchName.trim());
  useEffect(() => {
    const timer = setTimeout(() => setBranchTyped(draft.branchName.trim()), 400);
    return () => clearTimeout(timer);
  }, [draft.branchName]);
  const asked = useRef<string | null>(null);
  const pair = `${listed ?? ""}|${branchTyped.toLowerCase()}`;
  const seeks = draft.ifscCode === "" && !!listed && !draft.bankOther && branchTyped.length >= 2 && asked.current !== pair;
  const branches = useBankBranches({ bank: listed ?? "", search: branchTyped.slice(0, 60) }, seeks);
  useEffect(() => {
    if (!seeks || !branches.branches) return;
    asked.current = pair;
    const name = branchTyped.toLowerCase();
    const same = branches.branches.filter((b) => b.branch.toLowerCase() === name);
    // several of that name (SBI's Hiriyur in Bangalore Rural and in Hiriyur itself): the one in the town or district
    // of that name
    const inTown = same.filter((b) => [b.city, b.district].some((v) => v?.toLowerCase() === name));
    const one = same.length === 1 ? same[0] : inTown.length === 1 ? inTown[0] : null;
    if (one) onChangeRef.current({ ifscCode: one.ifsc });
  }, [seeks, branches.branches, pair, branchTyped]);

  const shows = (p: "bank" | "account" | "upi") => !part || part === p;

  return (
    <div className={cn("flex flex-col", rows ? "gap-3" : "gap-5")}>
      {shows("bank") && (
      <>
      {/* IFSC (optional), with what it found */}
      <Box rows={rows} label={t("ifsc")}>
        <input
          autoFocus
          value={draft.ifscCode}
          maxLength={11}
          autoCapitalize="characters"
          onChange={(e) =>
            onChange({ ifscCode: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })
          }
          placeholder="SBIN0001234"
          aria-invalid={show("ifscCode") || undefined}
          className={cn(input(show("ifscCode")), "tabular uppercase")}
        />
        {lookup.state === "looking" && (
          <span className="flex items-center gap-2 text-xs">
            <Spinner className="size-3.5" /> {t("lookingUp")}
          </span>
        )}
        {lookup.state === "missing" && <Hint className="text-xs">{t("notFound")}</Hint>}
        {lookup.state === "idle" && draft.ifscCode === "" && (
          <Hint className="text-xs">{t("ifscHint")}</Hint>
        )}
      </Box>

      {/* bank and branch: locked to the IFSC when it found them, otherwise picked and typed */}
      {fromIfsc ? (
        <>
          <Box rows={rows} label={t("bankName")}>
            <p className={locked}>
              <Lock className="size-4 shrink-0" aria-hidden />{" "}
              <span className="truncate">{draft.bankName}</span>
            </p>
          </Box>
          <Box rows={rows} label={t("branch")}>
            <p className={locked}>
              <Lock className="size-4 shrink-0" aria-hidden />{" "}
              <span className="truncate">{draft.branchName}</span>
            </p>
          </Box>
        </>
      ) : (
        <>
          <Box rows={rows} label={t("bankName")}>
            <PickMenu
              label={t("bankName")}
              current={
                draft.bankOther
                  ? t("otherBank")
                  : listed
                    ? titleCase(listed.toLowerCase())
                    : t("pickBank")
              }
              options={[
                ...bankNames.map((n) => ({ id: n, name: titleCase(n.toLowerCase()) })),
                { id: OTHER, name: t("otherBank") },
              ]}
              picked={draft.bankOther ? OTHER : (listed ?? "")}
              onPick={(id) =>
                onChange(
                  id === OTHER
                    ? { bankOther: true, bankName: "" }
                    : { bankOther: false, bankName: id },
                )
              }
              invalid={show("bankName") && !draft.bankOther}
              searchable
              searchLabel={t("searchBank")}
              noMatch={t("noBank")}
            />
          </Box>
          {draft.bankOther && (
            <Box rows={rows} label={t("otherBankName")}>
              <input
                value={draft.bankName}
                maxLength={NAME_MAX}
                onChange={(e) => onChange({ bankName: e.target.value })}
                aria-invalid={show("bankName") || undefined}
                className={input(show("bankName"))}
              />
            </Box>
          )}
          {/* a listed bank's branches can be searched (picking one fills in the IFSC); an Other bank's is typed */}
          <Box rows={rows} label={t("branch")}>
            {listed && !draft.bankOther ? (
              <BranchSearch
                bank={listed}
                value={draft.branchName}
                onType={(branchName) => onChange({ branchName })}
                onPick={(ifscCode) => onChange({ ifscCode })}
                invalid={show("branchName")}
                className={input(show("branchName"))}
              />
            ) : (
              <input
                value={draft.branchName}
                maxLength={NAME_MAX}
                onChange={(e) => onChange({ branchName: e.target.value })}
                aria-invalid={show("branchName") || undefined}
                className={input(show("branchName"))}
              />
            )}
          </Box>
        </>
      )}

      </>
      )}

      {shows("account") && (
      <>
      {/* the account number, typed twice when it's new or changed */}
      <Box rows={rows} label={t("accountNumber")}>
        <input
          value={draft.accountNumber}
          maxLength={18}
          inputMode="numeric"
          autoComplete="off"
          onChange={(e) => onChange({ accountNumber: e.target.value.replace(/\D/g, "") })}
          aria-invalid={show("accountNumber") || undefined}
          className={cn(input(show("accountNumber")), "tabular")}
        />
        {(() => {
          // the bank's own lengths, as a hint while typing and the reason when it's wrong
          const lengths = draft.bankName.trim() ? lengthsFor(draft.bankName) : null;
          const typedWrong =
            draft.accountNumber !== "" && lengths && !lengths.includes(draft.accountNumber.length);
          if (show("accountNumber") || typedWrong) {
            return (
              <Hint bad className="text-xs">
                {lengths
                  ? t("accountNumberBankHint", {
                      bank: titleCase(draft.bankName.toLowerCase()),
                      digits: lengths.join(" / "),
                      count: draft.accountNumber.length,
                    })
                  : t("accountNumberHint")}
              </Hint>
            );
          }
          return lengths ? (
            <Hint className="text-xs">
              {t("accountNumberBankLength", {
                bank: titleCase(draft.bankName.toLowerCase()),
                digits: lengths.join(" / "),
              })}
            </Hint>
          ) : null;
        })()}
      </Box>
      {needsAgain(draft) && (
        <Box rows={rows} label={t("accountNumberAgain")}>
          <input
            value={draft.accountNumberAgain}
            maxLength={18}
            inputMode="numeric"
            autoComplete="off"
            onPaste={(e) => e.preventDefault()}
            onChange={(e) => onChange({ accountNumberAgain: e.target.value.replace(/\D/g, "") })}
            aria-invalid={show("accountNumberAgain") || undefined}
            className={cn(input(show("accountNumberAgain")), "tabular")}
          />
          {show("accountNumberAgain") && (
            <Hint bad className="text-xs">{t("accountNumberMismatch")}</Hint>
          )}
        </Box>
      )}

      <Box rows={rows} label={t("holder")}>
        <input
          value={draft.accountHolderName}
          maxLength={HOLDER_MAX}
          autoCapitalize="words"
          onChange={(e) => onChange({ accountHolderName: nameChars(e.target.value) })}
          aria-invalid={show("accountHolderName") || undefined}
          className={input(show("accountHolderName"))}
        />
      </Box>
      <Box rows={rows} label={t("type")}>
        <PickMenu
          label={t("type")}
          current={draft.accountType ? t(`types.${draft.accountType}`) : t("pick")}
          options={TYPES.map((type) => ({ id: type, name: t(`types.${type}`) }))}
          picked={draft.accountType ?? "savings"}
          onPick={(accountType) => onChange({ accountType })}
          invalid={show("accountType")}
        />
      </Box>

      </>
      )}

      {/* the UPI IDs linked to it, each with the app it's in */}
      {shows("upi") && (
      <section className="flex flex-col gap-2">
        {!part && <h3 className="text-sm">{t("upiIds")}</h3>}
        {draft.upiIds.map((u, i) => {
          // what's wrong with it, shown once it's been typed out (or on saving)
          const problem =
            u.upiId.trim() === ""
              ? null
              : u.provider === null
                ? "app"
                : upiProblem(u.upiId, u.provider);
          const typedOut = u.upiId.includes("@") && u.upiId.split("@")[1]!.length >= 2;
          const wrong = problem !== null && (tried || (typedOut && problem === "handle"));
          return (
            // one card per UPI ID: "UPI ID n" with remove on the right, then its app, the ID and (with more than one)
            // whether it's the default, each label left of its box in rows
            <fieldset
              key={u.key}
              className="flex flex-col gap-3 rounded-control border border-chestnut/20 p-3"
            >
              <legend className="sr-only">{t("upiN", { n: i + 1 })}</legend>
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold" aria-hidden>
                  {t("upiN", { n: i + 1 })}
                </span>
                <button
                  type="button"
                  onClick={() => onChange({ upiIds: draft.upiIds.filter((x) => x.key !== u.key) })}
                  aria-label={t("removeUpi")}
                  className={`${ICON_BUTTON} size-9`}
                >
                  <Trash2 className="size-4" aria-hidden />
                </button>
              </div>
              <Box rows={rows} label={t("provider")}>
                <PickMenu
                  label={t("provider")}
                  current={u.provider ? t(`providers.${u.provider}`) : t("pickApp")}
                  options={APPS.map((app) => ({ id: app, name: t(`providers.${app}`) }))}
                  picked={u.provider ?? "phonepe"}
                  onPick={(provider) => setUpi(u.key, { provider })}
                  invalid={tried && u.upiId.trim() !== "" && u.provider === null}
                />
              </Box>
              <Box rows={rows} label={t("upi")}>
              <input
                value={u.upiId}
                maxLength={UPI_MAX}
                autoCapitalize="none"
                // a known handle picks its app by itself (@ybl → PhonePe)
                onChange={(e) => {
                  const upiId = e.target.value.replace(/\s/g, "").toLowerCase();
                  const app = appOfUpi(upiId);
                  setUpi(u.key, app ? { upiId, provider: app } : { upiId });
                }}
                placeholder="tejaswi@ybl"
                aria-invalid={wrong || undefined}
                className={input(wrong)}
              />
              {wrong && (
                <Hint bad className="text-xs">
                  {problem === "handle"
                    ? t("upiWrongHandle", { app: t(`providers.${u.provider!}`) })
                    : problem === "app"
                      ? t("upiPickApp")
                      : t("upiFormat")}
                </Hint>
              )}
              </Box>
              {/* with more than one: whether it's the default (its QR shows first on a receipt); switching another on makes
                  it the default, nothing moves */}
              {draft.upiIds.length > 1 && (
                <DefaultRow
                  rows={rows}
                  label={t("upiDefault")}
                  on={u.isDefault || (i === 0 && !draft.upiIds.some((x) => x.isDefault))}
                  onFlip={(on) => {
                    // switched on: this one is the default, where it is; the default can't be switched off, only another on
                    if (on) onChange({ upiIds: draft.upiIds.map((x) => ({ ...x, isDefault: x.key === u.key })) });
                  }}
                />
              )}
            </fieldset>
          );
        })}
        {show("upiIds") && <Hint bad className="text-xs">{t("upiHint")}</Hint>}
        {draft.upiIds.length < UPI_COUNT && (
          <button
            type="button"
            onClick={() =>
              onChange({ upiIds: [...draft.upiIds, { key: newKey(), upiId: "", provider: null, isDefault: false }] })
            }
            className={cn(ADD_ON_IVORY, "self-start")}
          >
            <Plus className="size-4" aria-hidden /> {t("addUpi")}
          </button>
        )}
      </section>
      )}
    </div>
  );
}
