"use client";

import { IndianRupee } from "lucide-react";
import { useState } from "react";

import { FieldMessage } from "~/components/ui/field-message";
import { NumberInput } from "~/components/ui/number-input";
import { RequiredMark } from "~/components/ui/required-mark";
import { rupees } from "~/lib/format";
import { cn } from "~/lib/utils";

import { fieldRow, input } from "../shared/form-basics";
import { JournalLedgerSearch } from "./ledger-search";
import { useOtherEntry } from "./state";

// the ledger debited: any (the credit's Next says when both are the same); one picked from the list moves on by itself; a new one waits for its head
export function DebitCard() {
  const { debitId, pickDebit, newDebit, setNewDebit, newDebitEntity, setNewDebitEntity, debitEntityEdit, setDebitEntityEdit, debitPlacesEdit, setDebitPlacesEdit, debitIndividual, setDebitIndividual, debitChoice, setDebitChoice } =
    useOtherEntry();
  return (
    <JournalLedgerSearch
      side="debit"
      value={debitId}
      onPick={pickDebit}
      individual={debitIndividual}
      onIndividual={setDebitIndividual}
      made={newDebit}
      onMade={setNewDebit}
      madeEntity={newDebitEntity}
      onMadeEntity={setNewDebitEntity}
      entityEdit={debitEntityEdit}
      onEntityEdit={setDebitEntityEdit}
      placesEdit={debitPlacesEdit}
      onPlacesEdit={setDebitPlacesEdit}
      choice={debitChoice}
      onChoice={setDebitChoice}
    />
  );
}

// the ledger credited: never the debited one (picked, made or added here), the same way
export function CreditCard() {
  const {
    creditId,
    pickCredit,
    newCredit,
    setNewCredit,
    newCreditEntity,
    setNewCreditEntity,
    creditEntityEdit,
    setCreditEntityEdit,
    creditPlacesEdit,
    setCreditPlacesEdit,
    debitId,
    creditIndividual,
    setCreditIndividual,
    creditChoice,
    setCreditChoice,
  } = useOtherEntry();
  return (
    <JournalLedgerSearch
      side="credit"
      value={creditId}
      onPick={pickCredit}
      individual={creditIndividual}
      onIndividual={setCreditIndividual}
      made={newCredit}
      onMade={setNewCredit}
      madeEntity={newCreditEntity}
      onMadeEntity={setNewCreditEntity}
      entityEdit={creditEntityEdit}
      onEntityEdit={setCreditEntityEdit}
      placesEdit={creditPlacesEdit}
      onPlacesEdit={setCreditPlacesEdit}
      choice={creditChoice}
      onChoice={setCreditChoice}
      except={debitId}
    />
  );
}

// the amount, a row: its name on the left, the box on the right (half the width on a wider screen). A lender debited:
// cut at what's left on the loan it settles while typing, with a line saying so
export function AmountCard() {
  const { t, tc, amount, setAmount, value, tried, cap } = useOtherEntry();
  const [capped, setCapped] = useState(false);
  const filled = value > 0;
  const type = (v: string) => {
    const over = cap !== null && Number(v) > cap;
    setCapped(over);
    setAmount(over ? String(cap) : v);
  };
  return (
    <>
    <label className={cn(fieldRow, "sm:w-[calc(50%-0.75rem)]")}>
      <span>
        {tc("q.amount")}
        <RequiredMark />
      </span>
      {/* a chestnut fill once there's an amount */}
      <div className={filled ? "text-ivory [&_button]:text-ivory" : undefined}>
        <div className="relative">
          <IndianRupee className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2" aria-hidden />
          <NumberInput
            id="amount-field"
            value={amount}
            onChange={type}
            decimals={2}
            maxDigits={13}
            placeholder="0"
            aria-invalid={(tried && value === 0) || undefined}
            className={cn(input(tried && value === 0), "min-h-12 pl-10 pr-3.5 text-right font-heading text-xl font-bold tabular", filled && "bg-chestnut text-ivory caret-ivory")}
          />
        </div>
      </div>
    </label>
    {(capped || (cap !== null && value > cap)) && <FieldMessage className="mt-0">{t("loan.onlyCan", { amount: rupees(cap!) })}</FieldMessage>}
    </>
  );
}
