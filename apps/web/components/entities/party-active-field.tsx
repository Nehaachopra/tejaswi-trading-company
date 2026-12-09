"use client";

import { useTranslations } from "next-intl";
import { useId } from "react";

import { FieldMessage } from "~/components/ui/field-message";
import { Hint } from "~/components/ui/hint";
import { Switch } from "~/components/ui/switch";

import { fieldRow } from "../transaction/shared/form-basics";

// a party's Active as a row, as a godown's edit: "Active" left, the switch right, why it was refused (if it was) and
// what being inactive means under it. Saved with the popup's Save
export function PartyActiveField({
  on,
  onFlip,
  error,
  hint,
}: {
  on: boolean;
  onFlip: (on: boolean) => void;
  error?: string | null;
  // what being inactive means, when it isn't a party's (a landlord's)
  hint?: string;
}) {
  const t = useTranslations("accounts.party.form");
  const tCommon = useTranslations("common");
  const label = useId();
  return (
    <div className={fieldRow}>
      <span id={label}>{tCommon("active")}</span>
      <span className="flex min-h-11 items-center">
        <Switch on={on} onFlip={onFlip} labelledBy={label} />
      </span>
      {error && <FieldMessage className="mt-0">{error}</FieldMessage>}
      <Hint className="text-xs">{hint ?? t("activeHint")}</Hint>
    </div>
  );
}
