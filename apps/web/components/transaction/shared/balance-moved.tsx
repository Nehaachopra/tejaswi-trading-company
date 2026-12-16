"use client";

import { useTranslations } from "next-intl";

import { ChangeAlert } from "~/components/ui/change-alert";
import { rupees } from "~/lib/format";

// a party's balance as one figure, as the server compares it: owed to us +, held by them as advance −, post-dated
// entries included
export type BalanceParts = {
  today: { amount: number; side: string };
  postDated: { amount: number; side: string } | null;
};
export const balanceSeen = (b: BalanceParts) =>
  Math.round(
    [b.today, b.postDated].reduce(
      (a, p) => a + (p ? (p.side === "debit" ? 1 : -1) * p.amount : 0),
      0,
    ) * 100,
  ) / 100;

// a save refused because the party's balance changed meanwhile (another save of theirs went first): the server's
// message starts with this, then the balance now. Null for any other failure
const BALANCE_CHANGED = "BALANCE_CHANGED:";
export function balanceNowOf(err: unknown): number | null {
  const message = (err as { message?: string }).message ?? "";
  return message.startsWith(BALANCE_CHANGED) ? Number(message.slice(BALANCE_CHANGED.length)) : null;
}

// that balance as a picked ledger's (to replace the one shown)
export const asBalanceParts = (now: number) => ({
  today: { amount: Math.abs(now), side: now < 0 ? ("credit" as const) : ("debit" as const) },
  postDated: null,
});

// the change alert for it: the heading, their old due and advance as shown (struck through) and as now, the question,
// and one answer that goes back to check the payment. `supplier`: what we owe them (+ is ours to pay) and what they
// hold of ours, named as a purchase names them
export function BalanceMovedAlert({
  moved,
  name,
  supplier = false,
  onCheck,
}: {
  moved: { was: number; now: number };
  name: string;
  supplier?: boolean;
  onCheck: () => void;
}) {
  const t = useTranslations("transactions.balanceMoved");
  // (a supplier's balance runs the other way: credit is what we owe them)
  const sign = supplier ? -1 : 1;
  const rows = [
    { key: "due", was: Math.max(0, sign * moved.was), now: Math.max(0, sign * moved.now) },
    { key: "advance", was: Math.max(0, -sign * moved.was), now: Math.max(0, -sign * moved.now) },
  ].filter((r) => r.was !== 0 || r.now !== 0);
  return (
    <ChangeAlert
      heading={t("title")}
      question={t("ask", { name })}
      yes={{ label: t("check"), onClick: onCheck }}
    >
      {rows.length > 0 && (
        <div className="tabular flex flex-col gap-1.5 rounded-control border border-chestnut/15 p-3.5 text-sm">
          {rows.map((r) => (
            <div key={r.key} className="flex items-baseline justify-between gap-4">
              <span>{t(r.key)}</span>
              <span className="flex shrink-0 items-baseline gap-2 text-base">
                {r.was !== r.now && <s className="opacity-60">{rupees(r.was)}</s>}
                <b>{rupees(r.now)}</b>
              </span>
            </div>
          ))}
        </div>
      )}
    </ChangeAlert>
  );
}
