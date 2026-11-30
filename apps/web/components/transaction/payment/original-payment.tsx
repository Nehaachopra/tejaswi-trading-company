"use client";

import { useLocale, useTranslations } from "next-intl";
import { bankNameIn } from "~/lib/bank-names";
import { rupees } from "~/lib/format";
import { type BankMode } from "@repo/trpc/client";
import { Figure, LeftRow } from "../shared/payment-stage";
import { usePaymentEntry } from "./state";

// an edit's saved payment, as first saved: what was handed over, and where from
export type SavedPaid = {
  amount: number;
  cashAmount: number;
  banks: { bankDetailsId: string; amount: number; mode: BankMode | null; referenceNumber: string | null }[];
};

// an edit's Original payment row above its Amount stage's box (a payment's, a salary's or an advance's), its arrow
// opening Paid from on the right: cash, then each bank account with how it was paid and its reference. Nothing on a
// new one
export function usePaidOn(saved: SavedPaid | null, banks: { id: string; bankName: string; last4: string }[] | undefined) {
  const t = useTranslations("transactions.payment.form");
  const tc = useTranslations("transactions.chat");
  const locale = useLocale();
  if (!saved) return undefined;
  const nameOf = (id: string) => {
    const b = banks?.find((x) => x.id === id);
    return b ? `${bankNameIn(b.bankName, locale)} ••${b.last4}` : t("account");
  };
  return {
    title: t("originalPayment"),
    amount: saved.amount,
    box: (
      <>
        {saved.cashAmount > 0 && <Figure label={tc("cash")} amount={rupees(saved.cashAmount)} />}
        {saved.banks.map((b) => (
          <div key={b.bankDetailsId} className="flex flex-col gap-1">
            <Figure label={nameOf(b.bankDetailsId)} amount={rupees(b.amount)} />
            {/* how it was paid, and its reference, under the account */}
            {b.mode && (
              <div className="flex items-baseline justify-between gap-3 text-xs text-chestnut/70">
                <span>{t(`modes.${b.mode}`)}</span>
                {b.referenceNumber && <span className="tabular break-all text-right">{b.referenceNumber}</span>}
              </div>
            )}
          </div>
        ))}
        <LeftRow label={t("originalTotal")} amount={saved.amount} />
      </>
    ),
  };
}

// an edited payment's
export function useOriginalPayment() {
  const { originalPaid, banks } = usePaymentEntry();
  return usePaidOn(originalPaid, banks);
}
