"use client";

import { useTranslations } from "next-intl";
import { useId } from "react";

import { fieldClass } from "~/components/ui/card-form";
import { Hint } from "~/components/ui/hint";
import { Switch } from "~/components/ui/switch";
import { cn } from "~/lib/utils";

import { Field, FieldRows, SECTION_TITLE, upiKey } from "../account/party/party-fields";
import { RupeeBox } from "../transaction/other/party-detail-form";
import { fieldRow } from "../transaction/shared/form-basics";
import type { LandlordDraft } from "./landlord-sheet";
import { PartyActiveField } from "./party-active-field";

// a two-column row of fields (one column on a phone), each label left and its box right
const ROW = "grid grid-cols-1 items-start gap-x-6 gap-y-3 @md:grid-cols-2";

// the UPI ID they're paid on (one), as a party's
const UPI_MAX = 255;

const input = (bad: boolean) => cn("min-h-11 w-full min-w-0 px-3 text-base placeholder:text-chestnut/60", fieldClass(bad));

// a landlord's Other details in the edit popup: Balance (the opening balance of their Rent payable on 1 April: plus, we
// owe them; a minus, they owe us), GST registered and the GSTIN (unregistered: we pay reverse-charge GST on their rent),
// PAN, the UPI ID they're paid on, then Active
export function LandlordOther({
  draft,
  set,
  balance,
  onBalance,
  bad,
  active,
  onActive,
  activeError,
}: {
  draft: LandlordDraft;
  set: (patch: Partial<LandlordDraft>) => void;
  balance: string;
  onBalance: (v: string) => void;
  // what's wrong, once Save was tried
  bad: { gstin: boolean; pan: boolean; upi: boolean };
  active: boolean;
  onActive: (on: boolean) => void;
  activeError: string | null;
}) {
  const t = useTranslations("accounts.party.form");
  const gstLabel = useId();
  const upi = draft.upiIds[0]?.upiId ?? "";

  return (
    <section className="@container flex flex-col gap-3">
      <h3 className={SECTION_TITLE}>{t("otherDetails")}</h3>
      <FieldRows>
        <div className="flex flex-col gap-3">
          {/* Balance, the opening balance on 1 April: a minus puts it the other way */}
          <div className={ROW}>
            <Field label={t("balance")}>
              <RupeeBox value={balance} onChange={onBalance} bad={false} negative />
            </Field>
          </div>

          {/* GST registered, then the GSTIN when they are (its state the address's) */}
          <div className={ROW}>
            <div className={fieldRow}>
              <span id={gstLabel}>{t("gstRegistered")}</span>
              <span className="flex min-h-11 items-center">
                <Switch on={draft.registered} onFlip={(registered) => set({ registered })} labelledBy={gstLabel} />
              </span>
              {!draft.registered && <Hint className="text-xs">{t("unregisteredNote")}</Hint>}
            </div>
            {draft.registered && (
              <Field label={t("gstinRequired")} required error={bad.gstin && t(draft.gstin ? "gstinHint" : "required")}>
                <input
                  value={draft.gstin}
                  maxLength={15}
                  autoCapitalize="characters"
                  onChange={(e) => set({ gstin: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })}
                  placeholder="29ABCDE1234F1Z5"
                  aria-invalid={bad.gstin || undefined}
                  className={cn(input(bad.gstin), "tabular uppercase")}
                />
              </Field>
            )}
          </div>

          {/* PAN, then the UPI ID they're paid on (one), typed straight in */}
          <div className={ROW}>
            <Field label={t("pan")}>
              <input
                value={draft.pan}
                maxLength={10}
                autoCapitalize="characters"
                onChange={(e) => set({ pan: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })}
                placeholder="ABCDE1234F"
                aria-invalid={bad.pan || undefined}
                className={cn(input(bad.pan), "tabular uppercase")}
              />
            </Field>
            <Field label={t("upiIds")} error={bad.upi && t("upiBad")}>
              <input
                value={upi}
                maxLength={UPI_MAX}
                autoCapitalize="none"
                inputMode="email"
                onChange={(e) => {
                  const upiId = e.target.value.toLowerCase().replace(/[^a-z0-9.@_-]/g, "");
                  set({ upiIds: upiId === "" ? [] : [{ key: draft.upiIds[0]?.key ?? upiKey(), upiId }] });
                }}
                placeholder="name@bank"
                aria-invalid={bad.upi || undefined}
                className={input(bad.upi)}
              />
            </Field>
          </div>

          {/* Active, as a party's */}
          <div className={ROW}>
            <PartyActiveField on={active} onFlip={onActive} error={activeError} hint={t("landlordActiveHint")} />
          </div>
        </div>
      </FieldRows>
    </section>
  );
}
