"use client";

import { ChevronDown, IndianRupee } from "lucide-react";
import { useState } from "react";

import { FieldMessage } from "~/components/ui/field-message";
import { NumberInput } from "~/components/ui/number-input";
import { RequiredMark } from "~/components/ui/required-mark";
import { rupees } from "~/lib/format";
import { cn } from "~/lib/utils";

import { LedgerSearch } from "../../pickers/ledger-picker";
import { chip, input } from "../../shared/form-basics";
import { PartyEditor } from "../../shared/party-editor";
import { FixedBanner } from "../../shared/amount-banner";
import { PaymentStage } from "../../shared/payment-stage";
import { usePaidOn } from "../original-payment";
import { AutoSwitch } from "../../shared/split-grid";
import { SalaryCards, useSalaryCards } from "./salary-cards";
import { SalaryTable } from "./salary-table";
import { useSalaryEntry } from "./state";

// the Paid for card: Salary or Advance, chips only; a tap moves on to who's paid (the same one again keeps what's there)
export function ForCard() {
  const { t, kind, setKind, tried, show } = useSalaryEntry();
  return (
    <div role="radiogroup" aria-label={t("for")} className="flex flex-wrap gap-2">
      {(["salary", "advance"] as const).map((k) => (
        <button
          key={k}
          type="button"
          role="radio"
          aria-checked={kind === k}
          onClick={() => {
            setKind(k);
            show("pay");
          }}
          className={cn(chip(kind === k), tried && kind === null && "border-danger")}
        >
          {t(`kinds.${k}`)}
        </button>
      ))}
    </div>
  );
}

// the Employees card, on its own after Paid for. A salary: the table of every employee owed. An advance: the
// employee, found and picked as a payment's supplier is (Edit and Change on the pick)
export function PayCard() {
  const { tc, kind, choice, setChoice, editing, setEditing, isEdit } = useSalaryEntry();
  return (
    <div className="flex flex-col gap-4">
      {kind === "salary" && <SalaryTable />}

      {kind === "advance" && (
        <div className="flex flex-col gap-2.5">
          <LedgerSearch
            purpose="payment"
            receiptKind={null}
            payee="employee"
            value={choice}
            onChange={setChoice}
            canAdd={false}
            // an edit: who was paid stays, only their details change
            locked={isEdit}
            onEdit={
              choice?.kind === "ledger" && choice.ledger.party
                ? () => setEditing((on) => !on)
                : undefined
            }
            placeholder={tc("hints.from")}
          />
          {editing && choice?.kind === "ledger" && choice.ledger.party && (
            <PartyEditor
              asksTypes
              rows
              ledger={choice.ledger}
              setLedger={(ledger) => setChoice({ kind: "ledger", ledger })}
              close={() => setEditing(false)}
            />
          )}
        </div>
      )}
    </div>
  );
}

// the Amount card, as a payment's. A salary: To pay, Left to pay pinned under it, then where it's paid from (a bank
// card per place, as a payment's). An advance: what they still owe, then the amount on the
// left and where it's paid from on the right
export function AmountCard() {
  const { t, kind, employee, originalPaid, banks } = useSalaryEntry();
  const original = usePaidOn(originalPaid, banks);
  // an advance's Original payment: its ⌄ opens where it was paid from under it
  const [originalOpen, setOriginalOpen] = useState(false);
  if (kind === "salary") return <SalaryAmount />;
  return (
    <div className="flex flex-col gap-4">
      {/* what they still owe, then the amount: rows as a payment's, as wide as its left side */}
      <div className="flex min-w-0 flex-col gap-2.5 sm:w-[calc(50%-1.5rem)]">
        {(employee?.advanceLeft ?? 0) > 0 && (
          <div className="tabular mb-2 flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0">{t("advanceLeft")}</span>
            <span className="shrink-0 whitespace-nowrap text-base font-semibold">
              {rupees(employee!.advanceLeft)}
            </span>
          </div>
        )}
        {/* an edit: what was saved, its ⌄ opening where it was paid from */}
        {original && (
          <>
            <div className="tabular flex items-center justify-between gap-3 text-sm">
              <span className="flex min-w-0 items-center font-semibold">
                {original.title}
                <button
                  type="button"
                  onClick={() => setOriginalOpen((o) => !o)}
                  aria-expanded={originalOpen}
                  aria-label={original.title}
                  className="ml-1 grid size-8 shrink-0 place-items-center rounded-control hover:bg-chestnut/8"
                >
                  <ChevronDown
                    className={cn("size-4 transition-transform", originalOpen && "rotate-180")}
                    aria-hidden
                  />
                </button>
              </span>
              <span className="shrink-0 whitespace-nowrap text-base font-bold">
                {rupees(original.amount)}
              </span>
            </div>
            {originalOpen && (
              <div className="flex min-w-0 flex-col gap-2.5 rounded-control bg-chestnut/[0.04] p-3">
                {original.box}
              </div>
            )}
          </>
        )}
        <AdvanceAmount />
      </div>
      {/* where it's paid from: one card, as a payment's, the meter over it; a faint line above */}
      <div className="border-t border-chestnut/15 pt-4">
        <SalaryCards />
      </div>
    </div>
  );
}

// an advance's amount, never more than the place it's paid from holds
function AdvanceAmount() {
  const { tc, amount, setAmount, value, most, setCapped, capText, tried, isEdit } =
    useSalaryEntry();
  // an edit: the amount as saved, fixed
  if (isEdit) return <FixedBanner label={tc("q.amount")} amount={value} />;
  return (
    <>
      {/* the amount as a payment's: its name on the left, its box on the right with what's typed at its right end */}
      <div className="flex min-w-0 items-center justify-between gap-3">
        <label htmlFor="amount-field" className="min-w-0 text-sm">
          {tc("q.amount")}
          <RequiredMark />
        </label>
        <div className="w-[60%] shrink-0 [&_input]:text-right">
          <div className="relative">
            <IndianRupee
              className="pointer-events-none absolute left-3.5 top-1/2 z-10 size-5 -translate-y-1/2"
              aria-hidden
            />
            <NumberInput
              id="amount-field"
              value={amount}
              onChange={(v) => {
                setCapped(null);
                setAmount(v);
              }}
              onCapped={setCapped}
              decimals={2}
              maxDigits={13}
              max={most ?? undefined}
              placeholder="0"
              aria-invalid={(tried && value === 0) || undefined}
              className={cn(
                input(tried && value === 0),
                "min-h-12 pl-11 pr-3.5 font-heading text-xl font-bold tabular",
              )}
            />
          </div>
        </div>
      </div>
      {capText && (
        <FieldMessage tone="warning" className="ml-auto mt-0 w-[60%]">
          {capText}
        </FieldMessage>
      )}
    </>
  );
}

// a salary's Amount stage, on the shared one: To pay in the chestnut box, Left to pay with its slider and Auto pinned
// under it while the cards below scroll, then a card per place
function SalaryAmount() {
  const { tpf, value, places, splitAuto, setSplitAuto, originalPaid, banks, isEdit } =
    useSalaryEntry();
  const cards = { ...useSalaryCards(), meterOutside: true };
  const placed = Math.round(places.reduce((sum, p) => sum + p.amount, 0) * 100) / 100;
  const original = usePaidOn(originalPaid, banks);
  return (
    <PaymentStage
      idPrefix="salary-payment"
      original={original}
      breakup={null}
      breakupLabel=""
      amountBox={<FixedBanner label={tpf("toPay")} amount={value} />}
      amount={value}
      placed={placed}
      leftLabel={tpf("leftToPay")}
      nothingLeftLabel={tpf("nothingLeft")}
      leftSlot={!isEdit && <AutoSwitch stacked on={splitAuto} set={setSplitAuto} />}
      cards={cards}
    />
  );
}
