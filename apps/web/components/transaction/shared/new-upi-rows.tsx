"use client";

import { appOfUpi, UPI_HANDLES, type UpiApp, upiFormatOk, upiProblem } from "@repo/trpc/client";
import { useTranslations } from "next-intl";

import { FieldMessage } from "~/components/ui/field-message";
import { RequiredMark } from "~/components/ui/required-mark";
import { cn } from "~/lib/utils";

import { fieldRow, input, pickRow } from "./form-basics";
import { PlacePicker } from "./place-picker";

// the UPI apps, as the bank account form lists them
const APPS = Object.keys(UPI_HANDLES) as UpiApp[];

export type NewUpi = { upiId: string; app: UpiApp | null };
export type NewUpiProblem = "empty" | "bad" | "handle" | "app" | "wrongApp" | "taken" | null;

// what's wrong with a typed UPI ID for one of our accounts: nothing typed, not name@bank, not a UPI app's handle, no app
// picked, a known handle but not the picked app's, or another account's
export function newUpiProblem(u: NewUpi, taken: (upiId: string) => boolean): NewUpiProblem {
  const id = u.upiId.trim();
  if (id === "") return "empty";
  if (!upiFormatOk(id)) return "bad";
  if (appOfUpi(id) === null) return "handle";
  if (u.app === null) return "app";
  if (upiProblem(id, u.app) !== null) return "wrongApp";
  if (taken(id)) return "taken";
  return null;
}

// an account by UPI with no UPI ID of ours (the admin's, in the + Source popup): the app it's in (picked by itself from
// a known handle, @ybl → PhonePe), then the ID, as a receipt asks them; added to the account with the transaction. Its
// mistakes show once Save is tapped
export function NewUpiRows({
  value,
  onChange,
  problem,
  tried,
}: {
  value: NewUpi;
  onChange: (next: NewUpi) => void;
  problem: NewUpiProblem;
  tried: boolean;
}) {
  const t = useTranslations("transactions.receipt.form");
  const tb = useTranslations("accounts.bank.form");
  const appBad = tried && problem === "app";
  const bad = tried && problem !== null && problem !== "app";
  return (
    <>
      {/* the app it's in: name left, the apps in an accordion right */}
      <div className={pickRow}>
        <span>
          {t("upiApp")}
          <RequiredMark />
        </span>
        <PlacePicker
          quiet
          bare
          alignEnd
          label={t("upiApp")}
          places={APPS.map((a) => ({ id: a, name: tb(`providers.${a}`), disabled: false }))}
          value={value.app}
          onPick={(a) => onChange({ ...value, app: a })}
          invalid={appBad}
        />
        {appBad && <FieldMessage className="mt-0">{tb("upiPickApp")}</FieldMessage>}
      </div>
      {/* the ID, typed at the box's right end; lowercase, letters, digits and . @ _ - only */}
      <label className={fieldRow}>
        <span>
          {t("ourUpi")}
          <RequiredMark />
        </span>
        <input
          type="text"
          inputMode="email"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={value.upiId}
          maxLength={255}
          onChange={(e) => {
            const next = e.target.value.toLowerCase().replace(/[^a-z0-9.@_-]/g, "");
            // a known handle picks its app by itself
            onChange({ upiId: next, app: appOfUpi(next) ?? value.app });
          }}
          placeholder="name@bank"
          aria-invalid={bad || undefined}
          className={cn(input(bad), "text-right")}
        />
        {bad && (
          <FieldMessage className="mt-0">
            {problem === "handle"
              ? t("ourUpiHandle", { handle: `@${value.upiId.trim().split("@")[1]}` })
              : problem === "wrongApp" && value.app
                ? tb("upiWrongHandle", { app: tb(`providers.${value.app}`) })
                : problem === "taken"
                  ? t("ourUpiTaken")
                  : t("ourUpiBad")}
          </FieldMessage>
        )}
      </label>
    </>
  );
}
