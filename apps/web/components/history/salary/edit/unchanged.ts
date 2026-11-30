import { indiaDay } from "~/components/account/balance";
import { type EditSalaryIn, type SalaryForEdit } from "~/providers/salary-edit";

// a blank box and nothing typed are the same
const text = (v: string | null | undefined) => (v ?? "").trim();

// whether the edit's save would write the salary or advance just as it was saved: the same day, each bank account's
// way of paying and reference, the cash voucher no. and the remarks (the amount and where it's paid from can't change).
// Nothing changed: Save goes back to its page instead of saving
export function salaryUnchanged(saved: SalaryForEdit, input: Omit<EditSalaryIn, "transactionId">) {
  const banks = input.sources.filter((s) => s.bankDetailsId !== null);
  const sameBanks =
    banks.length === saved.banks.length &&
    banks.every((b) => {
      const was = saved.banks.find((x) => x.bankDetailsId === b.bankDetailsId);
      return !!was && (b.mode ?? null) === was.mode && text(b.referenceNumber) === text(was.referenceNumber);
    });
  return (
    indiaDay(input.dateTime as Date) === indiaDay(saved.dateTime) &&
    sameBanks &&
    text(input.referenceNumber) === text(saved.referenceNumber) &&
    text(input.remarks) === text(saved.remarks)
  );
}
