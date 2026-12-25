import type { RouterInputs } from "@repo/trpc/client";

import { indiaDay } from "~/components/account/balance";
import { type ReceiptForEdit } from "~/providers/receipt-edit";

type ReceiptIn = RouterInputs["transactions"]["receipt"]["edit"]["receipt"];

// a blank box and nothing typed are the same
const text = (v: string | null | undefined) => (v ?? "").trim();

// whether the edit's save would write the receipt just as it was saved: the same day, the amount and what came into cash
// and each bank account (a loan received's can change), each bank account's way of coming in and reference, the cash
// reference, a loan received's terms (and a bank's or NBFC's loan account and EMI) and the remarks (who it came from
// and the TDS can't change). Nothing changed: Save goes back to its page instead of saving
export function receiptUnchanged(saved: ReceiptForEdit, r: ReceiptIn) {
  // the bank accounts in order: the first, then the others
  // (what each took in: the more accounts their own, the first the rest of the bank's part)
  // (what came in is the amount less any TDS they deducted, which an edit never changes)
  const cameIn = Math.round((r.amount - saved.tdsAmount) * 100) / 100;
  const cash = r.settledIn === "cash" ? cameIn : r.settledIn === "cashAndBank" ? (r.cashAmount ?? 0) : 0;
  const more = (r.moreBankParts ?? []).reduce((a, b) => a + Math.round(b.amount * 100), 0);
  const firstIn = (Math.round(cameIn * 100) - Math.round(cash * 100) - more) / 100;
  const banks = [
    ...(r.bankDetailsId ? [{ bankDetailsId: r.bankDetailsId, amount: firstIn, mode: r.bankMode ?? null, referenceNumber: r.referenceNumber ?? null }] : []),
    ...(r.moreBankParts ?? []).map((b) => ({ bankDetailsId: b.bankDetailsId, amount: b.amount, mode: b.mode ?? null, referenceNumber: b.referenceNumber ?? null })),
  ];
  const sameBanks =
    banks.length === saved.banks.length &&
    banks.every((b, i) => {
      const was = saved.banks[i]!;
      return (
        b.bankDetailsId === was.bankDetailsId &&
        Math.round(b.amount * 100) === Math.round(was.amount * 100) &&
        b.mode === was.mode &&
        text(b.referenceNumber) === text(was.referenceNumber)
      );
    });
  const loan = r.loan ?? null;
  const was = saved.loanTerms;
  const sameLoan =
    was === null
      ? loan === null
      : !!loan &&
        (loan.interestRate ?? null) === was.interestRate &&
        (loan.frequency ?? null) === was.frequency &&
        (loan.dueOn ?? null) === was.dueOn &&
        (loan.emiCount ?? null) === was.emiCount;
  const sameLender =
    saved.lender === null ||
    (!!r.lender &&
      text(r.lender.loanAccountNumber) === text(saved.lender.loanAccountNumber) &&
      (r.lender.emiAmount ?? null) === saved.lender.emiAmount);
  return (
    indiaDay(r.dateTime as Date) === indiaDay(saved.dateTime) &&
    Math.round(r.amount * 100) === Math.round(saved.amount * 100) &&
    Math.round(cash * 100) === Math.round(saved.cashAmount * 100) &&
    (r.bankUpiIds ?? []).length === 0 &&
    sameBanks &&
    text(r.cashReferenceNumber) === text(saved.cashReferenceNumber) &&
    sameLoan &&
    sameLender &&
    // (a loan given's new terms, held in the form, are a change)
    (r.loanTerms ?? []).length === 0 &&
    text(r.remarks) === text(saved.remarks)
  );
}
