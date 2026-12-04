"use client";

import { IndianRupee } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { FieldMessage } from "~/components/ui/field-message";
import { Hint } from "~/components/ui/hint";
import { NumberInput } from "~/components/ui/number-input";
import { RequiredMark } from "~/components/ui/required-mark";
import { rupees } from "~/lib/format";
import { cn } from "~/lib/utils";

import { fieldRow, input } from "../shared/form-basics";
import { PickedCard } from "../shared/picked-card";
import { NameAndType } from "../shared/name-and-type";
import { JournalLedgerSearch } from "./ledger-search";
import { NewLoanPart } from "./lender-loan";
import { useOtherEntry } from "./state";

// the ledger debited: any (the credit's Next says when both are the same); one picked from the list moves on by itself; a new one waits for its head
export function DebitCard() {
  const { lockedDebit, inactiveDebit } = useOtherEntry();
  return lockedDebit || inactiveDebit ? <FixedSide side="debit" /> : <DebitSearch />;
}

function DebitSearch() {
  const { debitId, pickDebit, newDebit, setNewDebit, newDebitEntity, setNewDebitEntity, debitEntityEdit, setDebitEntityEdit, debitIndividual, setDebitIndividual, debitBorrower, setDebitBorrower, debitChoice, setDebitChoice } =
    useOtherEntry();
  return (
    <JournalLedgerSearch
      side="debit"
      value={debitId}
      onPick={pickDebit}
      individual={debitIndividual}
      onIndividual={setDebitIndividual}
      borrower={debitBorrower}
      onBorrower={setDebitBorrower}
      made={newDebit}
      onMade={setNewDebit}
      madeEntity={newDebitEntity}
      onMadeEntity={setNewDebitEntity}
      entityEdit={debitEntityEdit}
      onEntityEdit={setDebitEntityEdit}
      choice={debitChoice}
      onChoice={setDebitChoice}
    />
  );
}

// the ledger credited: never the debited one (picked, made or added here), the same way
export function CreditCard() {
  const { lockedCredit, inactiveCredit } = useOtherEntry();
  return lockedCredit || inactiveCredit ? <FixedSide side="credit" /> : <CreditSearch />;
}

function CreditSearch() {
  const {
    creditId,
    pickCredit,
    newCredit,
    setNewCredit,
    newCreditEntity,
    setNewCreditEntity,
    creditEntityEdit,
    setCreditEntityEdit,
    debitId,
    creditIndividual,
    setCreditIndividual,
    creditBorrower,
    setCreditBorrower,
    creditChoice,
    setCreditChoice,
    debit,
  } = useOtherEntry();
  return (
    <JournalLedgerSearch
      side="credit"
      value={creditId}
      onPick={pickCredit}
      individual={creditIndividual}
      onIndividual={setCreditIndividual}
      borrower={creditBorrower}
      onBorrower={setCreditBorrower}
      made={newCredit}
      onMade={setNewCredit}
      madeEntity={newCreditEntity}
      onMadeEntity={setNewCreditEntity}
      entityEdit={creditEntityEdit}
      onEntityEdit={setCreditEntityEdit}
      choice={creditChoice}
      onChoice={setCreditChoice}
      except={debitId}
      // (a bad debt's credit: always a party, its choices fixed)
      fixed={debit?.key === "badDebts"}
    />
  );
}

// an edit's side kept as saved (its loan or due partly paid back, an old due's party, both sides of a bad debt, or its
// ledger inactive now): its ledger alone with its Type, no Edit or Change, and why under it (inactive: a hint, just
// above Next)
function FixedSide({ side }: { side: "debit" | "credit" }) {
  const { t, edited, savedName, keptLoan, keptGiven, creditLoan, setCreditLoan, debitGiven, setDebitGiven, tried, day } = useOtherEntry();
  const th = useTranslations("accounts.overview.heads");
  const s = edited![side];
  return (
    <div className="flex flex-col gap-2">
      <PickedCard>
        <NameAndType name={savedName(s)} type={th(s.head as "asset")} />
      </PickedCard>
      {s.inactive ? (
        <Hint className="text-sm">{t("edit.inactive")}</Hint>
      ) : (
        <p className="text-sm">{t(edited!.kind !== "journal" ? "edit.lockedFixed" : s.interestOnly ? "edit.lockedInterest" : "edit.lockedPaid")}</p>
      )}
      {/* (the loan it made: its terms still editable) */}
      {side === "credit" && keptLoan && !s.inactive && (
        <NewLoanPart draft={creditLoan} onChange={(patch) => setCreditLoan((d) => ({ ...d, ...patch }))} tried={tried} day={day} />
      )}
      {side === "debit" && keptGiven && !s.inactive && (
        <NewLoanPart draft={debitGiven} onChange={(patch) => setDebitGiven((d) => ({ ...d, ...patch }))} tried={tried} day={day} />
      )}
    </div>
  );
}

// the amount, a row: its name on the left, the box on the right (half the width on a wider screen). A lender debited:
// cut at what's left on the loan it settles while typing, with a line saying so
export function AmountCard() {
  const { t, tc, amount, setAmount, value, tried, cap: loanCap, most } = useOtherEntry();
  const [capped, setCapped] = useState(false);
  const filled = value > 0;
  // (an edited bad debt: never more than was left on the dues it wrote off)
  const cap = loanCap !== null && most !== null ? Math.min(loanCap, most) : (loanCap ?? most);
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
    {(capped || (cap !== null && value > cap)) && (
      <FieldMessage className="mt-0">{cap === most ? t("edit.onlyLeft", { amount: rupees(cap!) }) : t("loan.onlyCan", { amount: rupees(cap!) })}</FieldMessage>
    )}
    </>
  );
}
