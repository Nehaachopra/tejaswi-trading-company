"use client";

import { ArrowLeft, Building2, CircleAlert, CreditCard, Wallet } from "lucide-react";
import Link from "~/components/ui/app-link";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { AmountRangeFilter, type AmountRange, inAmount } from "~/components/ui/amount-range-filter";
import { Spinner } from "~/components/ui/icons/spinner";
import { FilterToggle, ListBar } from "~/components/ui/list-bar";
import { PageHead } from "~/components/ui/page-head";
import { PAGE } from "~/components/ui/page-styles";
import { PieLegend, type PiePart } from "~/components/ui/pie-legend";
import { useBankName } from "~/lib/bank-names";
import { useBanks } from "~/providers/accounts";

import { postDatedText } from "../balance";
import { LedgerTile } from "../ledger-tile";
import { SignedAmount } from "../signed-amount";

// /account/bank, admin only and view only (accounts are added and edited in Entities). The head (as a ledger group's):
// Bank, then a pie of the balance by account; the list bar: how many accounts and their balance together, then Show
// inactive, a balance range and a search (bank, branch, IFSC or account number); then a tile per account opening its page
export function BanksBoard() {
  // bank names in the language picked
  const bankName = useBankName();
  const t = useTranslations("accounts.bank");
  const tp = useTranslations("accounts.bank.accountPie");
  const tb = useTranslations("accounts.overview.listBar");
  const [showInactive, setShowInactive] = useState(false);
  const list = useBanks(showInactive);
  const [search, setSearch] = useState("");
  // the balance range
  const [range, setRange] = useState<AmountRange | null>(null);
  const [picked, setPicked] = useState({ min: "", max: "" });
  const needle = search.trim().toLowerCase();
  const shown = (list.banks ?? []).filter(
    (b) =>
      (needle === "" ||
        [b.bankName, b.branchName, b.ifscCode ?? "", b.accountNumber].some((v) => v.toLowerCase().includes(needle))) &&
      inAmount(b.balance.today.amount, range, picked),
  );
  // what's in the bank adds; an overdrawn account takes off
  const combined =
    Math.round(shown.reduce((sum, b) => sum + (b.balance.today.side === "debit" ? 1 : -1) * b.balance.today.amount, 0) * 100) /
    100;
  // the pie: each account with money in it, by bank and its last digits
  const parts: PiePart[] = (list.banks ?? [])
    .filter((b) => b.balance.today.side === "debit" && b.balance.today.amount > 0)
    .map((b) => ({ key: b.id, name: `${bankName(b.bankName)} ••${b.last4}`, quantity: b.balance.today.amount }));

  return (
    <main className={`${PAGE} pb-16`}>
      {/* back to Asset, where Bank sits */}
      <Link
        href="/account/asset"
        className="inline-flex min-h-11 items-center gap-2 text-sm text-ivory/80 hover:text-ivory"
      >
        <ArrowLeft className="size-4" aria-hidden /> {t("toAccounts")}
      </Link>

      <div className="mt-1">
        {/* the head: Bank, then its balance by account */}
        <PageHead
          name={t("title")}
          insights={
            !list.loadFailed && (
              <section aria-label={tp("pieLabel")}>
                <PieLegend
                  parts={parts}
                  loading={list.loading}
                  emptyText={tp("pieEmpty")}
                  otherLabel={tp("more")}
                  totalLabel={tp("pieTotal")}
                  prefix="₹"
                />
              </section>
            )
          }
        />

      </div>

        {/* how many accounts and their balance together, then Show inactive, the balance range and the search */}
        <div className="mt-3" />
        <ListBar
          stats={[
            { value: list.loading ? null : shown.length, label: tb("countLabel") },
            { value: list.loading ? null : Math.abs(combined), label: tb("combined"), prefix: combined < 0 ? "−₹" : "₹" },
          ]}
          filters={
            <>
              <FilterToggle label={tb("showInactive")} on={showInactive} onFlip={setShowInactive} />
              <AmountRangeFilter
                label={tb("balance")}
                allLabel={tb("allBalances")}
                rangeLabels={{
                  zero: tb("ranges.zero"),
                  small: tb("ranges.small"),
                  mid: tb("ranges.mid"),
                  large: tb("ranges.large"),
                  custom: tb("ranges.custom"),
                }}
                minLabel={tb("min")}
                maxLabel={tb("max")}
                range={range}
                onRange={setRange}
                picked={picked}
                onPicked={setPicked}
              />
            </>
          }
          search={{ label: t("search"), value: search, onChange: setSearch, maxLength: 50 }}
        />

      {/* the accounts */}
      {list.loading ? (
        <p className="mt-16 flex items-center justify-center gap-2 text-ivory/70">
          <Spinner /> {t("loading")}
        </p>
      ) : list.loadFailed ? (
        <p role="alert" className="mt-16 flex items-center justify-center gap-2">
          <CircleAlert className="size-4" aria-hidden /> {t("loadError")}
        </p>
      ) : shown.length === 0 ? (
        // none yet: they're added in Entities
        <p className="mt-16 text-center text-ivory/70">
          {needle || range ? (
            t("noMatch")
          ) : (
            <>
              {t("emptyView")}{" "}
              <Link href="/entities" className="font-semibold text-ivory underline underline-offset-4">
                {t("addFirst")}
              </Link>
            </>
          )}
        </p>
      ) : (
        // a tile per account, as a party's: the bank (with Inactive), its last digits and type; the balance and the arrow
        <ul className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((b) => (
            <LedgerTile
              key={b.id}
              label={bankName(b.bankName)}
              active={b.isActive}
              inactiveLabel={t("inactive")}
              href={`/account/bank/${b.id}`}
              details={
                // the account (its last digits) and its type, then the branch, each with its icon
                <span className="flex flex-col gap-0.5 text-xs opacity-70">
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                    <span className="tabular inline-flex items-center gap-1 whitespace-nowrap">
                      <CreditCard className="size-3" aria-hidden /> ••{b.last4}
                    </span>
                    <span className="inline-flex min-w-0 items-center gap-1">
                      <Wallet className="size-3 shrink-0" aria-hidden />
                      <span className="truncate">{t(`form.types.${b.accountType}`)}</span>
                    </span>
                  </span>
                  <span className="inline-flex min-w-0 items-center gap-1">
                    <Building2 className="size-3 shrink-0" aria-hidden />
                    <span className="truncate">{b.branchName}</span>
                  </span>
                </span>
              }
              amount={<SignedAmount balance={b.balance.today} head="asset" className="tabular font-semibold" />}
              postDated={
                b.balance.postDated ? t("postDated", { amount: postDatedText(b.balance.postDated, "asset") }) : null
              }
            />
          ))}
        </ul>
      )}
    </main>
  );
}
