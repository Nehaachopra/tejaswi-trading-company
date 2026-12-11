"use client";

import { ArrowLeft, Building2, CircleAlert, CreditCard, Pencil, Wallet } from "lucide-react";
import Link from "~/components/ui/app-link";
import { useTranslations } from "next-intl";

import { PageHead } from "~/components/ui/page-head";
import { HEAD_TAG, MAIN_ON_IVORY, PAGE } from "~/components/ui/page-styles";
import { Spinner } from "~/components/ui/icons/spinner";
import { useBankName } from "~/lib/bank-names";
import { titleCase } from "~/lib/format";
import { useBank } from "~/providers/accounts";

import { BalanceTrend } from "../balance-trend";
import { DeleteLedger } from "../delete-ledger";
import { LedgerSection } from "../ledger-section";

// /account/bank/[account], admin only, as a party's page: the head (the bank with Inactive, the account's last digits
// and type, its branch; its balance at each month end as a line; Edit details, opening its edit popup in Entities), then
// the list bar and its ledger. It is added and made inactive in Entities
export function BankPage({ bankId }: { bankId: string }) {
  // bank names in the language picked
  const bankName = useBankName();
  const t = useTranslations("accounts.bank");
  const th = useTranslations("accounts.party.ledgerHead");
  const read = useBank(bankId);

  return (
    <main className={`${PAGE} pb-16`}>
      {/* back to the list */}
      <Link
        href="/account/bank"
        className="inline-flex min-h-11 items-center gap-2 text-sm text-ivory/80 hover:text-ivory"
      >
        <ArrowLeft className="size-4" aria-hidden /> {t("back")}
      </Link>

      {read.loading ? (
        <p className="mt-16 flex items-center justify-center gap-2 text-ivory/70">
          <Spinner /> {t("loading")}
        </p>
      ) : !read.bank ? (
        <p role="alert" className="mt-16 flex items-center justify-center gap-2">
          <CircleAlert className="size-4" aria-hidden />{" "}
          {read.notFound ? t("errors.gone") : t("loadError")}
        </p>
      ) : (
        (() => {
          const b = read.bank;
          return (
            <div className="mt-1 flex flex-col gap-3">
              {/* the head: the bank and the account's details, the month-end balance line, Edit details */}
              <PageHead
                name={bankName(b.bankName)}
                tags={!b.isActive && <span className={HEAD_TAG}>{t("inactive")}</span>}
                details={
                  <span className="-mt-2 flex flex-col gap-0.5 text-xs opacity-70">
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                      <span className="tabular inline-flex items-center gap-1 whitespace-nowrap">
                        <CreditCard className="size-3" aria-hidden /> ••{b.last4}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Wallet className="size-3 shrink-0" aria-hidden /> {t(`form.types.${b.accountType}`)}
                      </span>
                    </span>
                    <span className="inline-flex min-w-0 items-center gap-1">
                      <Building2 className="size-3 shrink-0" aria-hidden />
                      <span className="truncate">{titleCase(b.branchName)}</span>
                    </span>
                  </span>
                }
                insights={<BalanceTrend ledgerId={b.ledgerId} usual="debit" />}
                // Edit details, then Delete (with why not under it)
                actions={
                  <>
                    <Link href={`/entities?edit=${b.id}`} className={MAIN_ON_IVORY}>
                      <Pencil className="size-4" aria-hidden /> {th("edit")}
                    </Link>
                    <DeleteLedger ledgerId={b.ledgerId} name={bankName(b.bankName)} backTo="/account/bank" />
                  </>
                }
              />

              {/* the list bar, then its ledger */}
              <LedgerSection
                ledgerId={b.ledgerId}
                name={bankName(b.bankName)}
                head="asset"
                balance={b.balance}
                // under "{bank} account": its number and type, with their icons
                details={
                  <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm opacity-70">
                    <span className="tabular inline-flex items-center gap-1 whitespace-nowrap">
                      <CreditCard className="size-3.5" aria-hidden /> {b.accountNumber}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Wallet className="size-3.5 shrink-0" aria-hidden /> {t(`form.types.${b.accountType}`)}
                    </span>
                  </span>
                }
              />
            </div>
          );
        })()
      )}
    </main>
  );
}
