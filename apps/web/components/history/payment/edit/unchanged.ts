import type { RouterInputs } from "@repo/trpc/client";

import { indiaDay } from "~/components/account/balance";
import { type PaymentForEdit } from "~/providers/payment-edit";

type PaymentIn = RouterInputs["transactions"]["payment"]["edit"]["payment"];

// a blank box and nothing typed are the same
const text = (v: string | null | undefined) => (v ?? "").trim();

// whether the edit's save would write the payment just as it was saved: the same day, who it was paid to, each bank
// account's way of paying and reference, the cash reference, the GST bill, the loan terms and the remarks (the amount
// and where it's paid from can't change). Nothing changed: Save goes back to its page instead of saving
export function paymentUnchanged(saved: PaymentForEdit, p: PaymentIn) {
  // the bank accounts in order: the first, then the others
  const banks = [
    ...(p.bankDetailsId ? [{ bankDetailsId: p.bankDetailsId, mode: p.bankMode ?? null, referenceNumber: p.referenceNumber ?? null }] : []),
    ...(p.moreBankParts ?? []).map((b) => ({ bankDetailsId: b.bankDetailsId, mode: b.mode ?? null, referenceNumber: b.referenceNumber ?? null })),
  ];
  const sameBanks =
    banks.length === saved.banks.length &&
    banks.every((b, i) => {
      const was = saved.banks[i]!;
      return b.bankDetailsId === was.bankDetailsId && b.mode === was.mode && text(b.referenceNumber) === text(was.referenceNumber);
    });
  const gst = p.gst ?? null;
  const sameGst =
    saved.gst === null
      ? gst === null
      : gst?.mode === "bill" &&
        gst.gstin === saved.gst.gstin &&
        gst.billNumber === saved.gst.billNumber &&
        gst.billDate === saved.gst.billDate &&
        gst.rate === saved.gst.rate;
  const loan = p.loan ?? null;
  const sameLoan =
    saved.loanTerms === null
      ? loan === null
      : !!loan &&
        loan.interestRate === saved.loanTerms.interestRate &&
        loan.frequency === saved.loanTerms.frequency &&
        (loan.dueOn ?? null) === saved.loanTerms.dueOn;
  return (
    indiaDay(p.dateTime as Date) === indiaDay(saved.dateTime) &&
    (p.paidToLedgerId ?? null) === (saved.to?.id ?? null) &&
    !p.newParty &&
    !p.newLedger &&
    !p.newPayee &&
    !p.pan &&
    !p.payeeUpiId &&
    (p.payeeLedgerId ?? null) === (saved.payeeLandlordId ? null : (saved.payee?.id ?? null)) &&
    (p.payeeLandlordId ?? null) === saved.payeeLandlordId &&
    sameBanks &&
    text(p.cashReferenceNumber) === text(saved.cashReferenceNumber) &&
    sameGst &&
    sameLoan &&
    text(p.remarks) === text(saved.remarks)
  );
}
