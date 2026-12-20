"use client";

import { useTranslations } from "next-intl";

import { ChangeAlert } from "~/components/ui/change-alert";
import { rupees } from "~/lib/format";

// a loan received refused because what we owe the person on their loans grew meanwhile (another loan of theirs saved
// first): the change alert, Total loan due as shown (struck through) and as now, the question, and one answer that goes
// back to check the amount
export function LoanDueMovedAlert({
  moved,
  name,
  onCheck,
}: {
  moved: { was: number; now: number };
  name: string;
  onCheck: () => void;
}) {
  const t = useTranslations("transactions.receipt.form.loanDueMoved");
  const tf = useTranslations("transactions.receipt.form");
  return (
    <ChangeAlert heading={t("title")} question={t("ask", { name })} yes={{ label: t("check"), onClick: onCheck }}>
      <div className="tabular flex items-baseline justify-between gap-4 rounded-control border border-chestnut/15 p-3.5 text-sm">
        <span>{tf("totalLoanDue")}</span>
        <span className="flex shrink-0 items-baseline gap-2 text-base">
          <s className="opacity-60">{rupees(moved.was)}</s>
          <b>{rupees(moved.now)}</b>
        </span>
      </div>
    </ChangeAlert>
  );
}
