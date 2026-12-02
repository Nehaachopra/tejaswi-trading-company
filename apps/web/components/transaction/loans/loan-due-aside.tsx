"use client";

import { useTranslations } from "next-intl";

import { rupees } from "~/lib/format";
import { cn } from "~/lib/utils";
import { useOpenLoansOf } from "~/providers/dues";

import { type Pickable } from "../pickers/ledger-picker";

// beside each person in a loan's search (and once picked): what's left on the open loans of this kind with them, from
// the loans themselves, never their ledger (an employee's holds their salary too); nothing when there's none.
// `kind`: loans we gave (Loan given) or loans we took (Loan received)
export function useLoanDueAside(kind: "loanGiven" | "loanTaken", on: boolean) {
  const tpick = useTranslations("transactions.picker");
  const { loans } = useOpenLoansOf({ kind, partyId: null }, on);
  return function loanDue(l: Pickable, picked: boolean) {
    const theirs = (loans ?? []).filter((d) => d.partyId === l.referenceId);
    if (theirs.length === 0) return null;
    const left = Math.round(theirs.reduce((sum, d) => sum + d.left, 0) * 100) / 100;
    return (
      // as a supplier's due: the amount level with the name, the words under it
      <span className={cn("flex shrink-0 flex-col items-end gap-0.5 text-right", picked && "justify-between self-stretch")}>
        <span className="tabular text-sm font-semibold">{rupees(left)}</span>
        <span className="text-xs opacity-70">
          {theirs.length > 1 ? tpick("loansDue", { count: theirs.length }) : tpick("loanDue")}
        </span>
      </span>
    );
  };
}
