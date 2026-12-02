import type { RouterInputs } from "@repo/trpc/client";

import { indiaDay } from "~/components/account/balance";
import { type ReceiptForEdit } from "~/providers/receipt-edit";

type ReceiptIn = RouterInputs["transactions"]["receipt"]["edit"]["receipt"];

// a blank box and nothing typed are the same
const text = (v: string | null | undefined) => (v ?? "").trim();

// whether the edit's save would write the receipt just as it was saved: the same day, each bank account's way of coming
// in and reference, the cash reference, a loan received's terms (and a bank's or NBFC's loan account and EMI) and the
// remarks (who it came from, the amount, where it came in and the TDS can't change). Nothing changed: Save goes back to
// its page instead of saving
export function receiptUnchanged(saved: ReceiptForEdit, r: ReceiptIn) {
  // the bank accounts in order: the first, then the others
  const banks = [
    ...(r.bankDetailsId ? [{ bankDetailsId: r.bankDetailsId, mode: r.bankMode ?? null, referenceNumber: r.referenceNumber ?? null }] : []),
    ...(r.moreBankParts ?? []).map((b) => ({ bankDetailsId: b.bankDetailsId, mode: b.mode ?? null, referenceNumber: b.referenceNumber ?? null })),
  ];
  const sameBanks =
    banks.length === saved.banks.length &&
    banks.every((b, i) => {
      const was = saved.banks[i]!;
      return b.bankDetailsId === was.bankDetailsId && b.mode === was.mode && text(b.referenceNumber) === text(was.referenceNumber);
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
    (r.bankUpiIds ?? []).length === 0 &&
    sameBanks &&
    text(r.cashReferenceNumber) === text(saved.cashReferenceNumber) &&
    sameLoan &&
    sameLender &&
    text(r.remarks) === text(saved.remarks)
  );
}
