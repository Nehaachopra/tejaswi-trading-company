"use client";

import { useTranslations } from "next-intl";

import { fieldClass } from "~/components/ui/card-form";
import { cn } from "~/lib/utils";

import {
  CommissionField,
  draftProblems,
  EmploymentFields,
  Field,
  FieldRows,
  PanField,
  type PartyDraft,
  SECTION_TITLE,
  upiKey,
} from "../account/party/party-fields";
import { RupeeBox } from "../transaction/other/party-detail-form";
import { PartyActiveField } from "./party-active-field";

// the UPI ID they're paid on (one), as Others asks it
const UPI_MAX = 255;

// a two-column row of fields (one column on a phone), each label left and its box right
const ROW = "grid grid-cols-1 items-start gap-x-6 gap-y-3 @md:grid-cols-2";

// TDS deducted above the balance (either way)
export const tdsOverBalance = (d: PartyDraft) => Number(d.tdsBefore) > Math.abs(Number(d.paidBefore));

// an edit popup's Other details: an employee's joining date, salary and pay day, or an agent's commission; then Balance
// (the opening balance on 1 April, signed: plus on the party's usual side, a minus the other way), the TDS deducted on
// it (`asksTds`: never an employee's; an agent's only while TDS is on), PAN, the UPI ID they're paid on, then Active
export function EditPartyOther({
  kind,
  asksTds,
  draft,
  onChange,
  tried,
  active,
  onActive,
  activeError,
}: {
  kind: "customer" | "supplier" | "customer_supplier" | "employee" | "agent" | "borrower" | "lender" | "none";
  asksTds: boolean;
  draft: PartyDraft;
  onChange: (patch: Partial<PartyDraft>) => void;
  tried: boolean;
  active: boolean;
  onActive: (on: boolean) => void;
  activeError: string | null;
}) {
  const t = useTranslations("accounts.party.form");
  const problems = draftProblems(draft).party;
  const upi = draft.upiIds[0]?.upiId ?? "";
  const upiWrong = tried && problems.upi;

  return (
    <section className="@container flex flex-col gap-3">
      <h3 className={SECTION_TITLE}>{t("otherDetails")}</h3>
      <FieldRows>
        <div className="flex flex-col gap-3">
          {/* an employee's pay: joining date, monthly salary, pay day */}
          {kind === "employee" && <EmploymentFields draft={draft} onChange={onChange} tried={tried} />}
          {/* an agent's commission */}
          {kind === "agent" && (
            <div className={ROW}>
              <CommissionField draft={draft} onChange={onChange} />
            </div>
          )}

          {/* Balance, the opening balance on 1 April: a minus puts it the other way */}
          <div className={ROW}>
            <Field label={t("balance")}>
              <RupeeBox value={draft.paidBefore} onChange={(paidBefore) => onChange({ paidBefore })} bad={false} negative />
            </Field>
          </div>

          {/* the TDS deducted on it (never more than the balance) */}
          {asksTds && (
            <div className={ROW}>
              <Field label={t("tdsDeducted")} error={tdsOverBalance(draft) && t("tdsOver")}>
                <RupeeBox value={draft.tdsBefore} onChange={(tdsBefore) => onChange({ tdsBefore })} bad={tdsOverBalance(draft)} />
              </Field>
            </div>
          )}

          {/* PAN, then the UPI ID they're paid on (one), typed straight in */}
          <div className={ROW}>
            <PanField draft={draft} onChange={onChange} bad={tried && problems.pan} />
            <Field label={t("upiIds")} error={upiWrong && t("upiBad")}>
              <input
                value={upi}
                maxLength={UPI_MAX}
                autoCapitalize="none"
                inputMode="email"
                onChange={(e) => {
                  const upiId = e.target.value.toLowerCase().replace(/[^a-z0-9.@_-]/g, "");
                  onChange({ upiIds: upiId === "" ? [] : [{ key: draft.upiIds[0]?.key ?? upiKey(), upiId }] });
                }}
                placeholder="name@bank"
                aria-invalid={upiWrong || undefined}
                className={cn("min-h-11 w-full min-w-0 px-3 text-base placeholder:text-chestnut/60", fieldClass(upiWrong))}
              />
            </Field>
          </div>

          {/* Active, as a godown's edit */}
          <div className={ROW}>
            <PartyActiveField on={active} onFlip={onActive} error={activeError} />
          </div>
        </div>
      </FieldRows>
    </section>
  );
}
