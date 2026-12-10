"use client";

import { CircleAlert } from "lucide-react";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { PAGE } from "~/components/ui/page-styles";
import { AmountRangeFilter, type AmountRange, inAmount } from "~/components/ui/amount-range-filter";
import { FilterToggle, ListBar } from "~/components/ui/list-bar";
import { PageHead } from "~/components/ui/page-head";
import { Spinner } from "~/components/ui/icons/spinner";
import { useAccountsOverview } from "~/providers/accounts";
import type { RouterOutputs } from "@repo/trpc/client";

import { HeadMonths } from "./group-months";
import { HeadInsights } from "./head-insights";
import { postDatedText, usualSide } from "./balance";
import { SignedAmount } from "./signed-amount";
import { useLedgerName } from "./ledger-name";
import { GroupHead } from "../entities/group-parts";
import { AccountCard, CARD_GRID, CardTag } from "./account-card";
import { GroupTile } from "./group-tile";

type Head = RouterOutputs["accounts"]["overview"]["heads"][number];

// where each sub-group's ledgers are listed; the rest come with their steps
const MASTER_PAGE: Record<string, string | undefined> = {
  bank: "/account/bank",
  debtors: "/account/debtor",
  creditors: "/account/creditor",
  debtorCreditors: "/account/debtor-creditor",
  parties: "/account/parties",
  // bank loans, the rent owed to each landlord, and employees: their ledgers listed on one page (they are added and
  // changed in Entities)
  lenders: "/account/group/lenders",
  // people who lend to us, and brokers we pay
  personalLenders: "/account/group/personalLenders",
  agents: "/account/group/agents",
  rentPayable: "/account/group/rentPayable",
  employees: "/account/group/employees",
  // the GST owed: output and reverse-charge GST together
  gstPayable: "/account/group/gstPayable",
  // the GST we can claim: input CGST, SGST and IGST together
  gstInput: "/account/group/gstInput",
};

// a head's own page, admin only (Asset, Liability, Income, Expense, Profit, Loss): its name and insights, the list bar,
// then its sub-groups (Bank, Debtors ...) as tiles and the ledgers directly under it as rows opening their statements
export function AccountsBoard({ only }: { only: Head["head"] }) {
  const t = useTranslations("accounts.overview");
  const overview = useAccountsOverview();
  const heads = overview.heads.filter((h) => h.head === only);
  const nameOf = useLedgerName();

  // the search: ledger and sub-group names, as they read in this language
  const [search, setSearch] = useState("");
  const needle = search.trim().toLowerCase();
  const fits = (name: string) => needle === "" || name.toLowerCase().includes(needle);

  const tb = useTranslations("accounts.overview.listBar");
  const [showInactive, setShowInactive] = useState(false);
  const [range, setRange] = useState<AmountRange | null>(null);
  const [picked, setPicked] = useState({ min: "", max: "" });
  // a head's sub-groups and ledgers the search and the filters leave; the filters (inactive, balance) are for ledgers only,
  // never sub-groups
  const shownOf = (h: Head) => ({
    masters: h.masters.filter((m) => fits(t(`masters.${m.key}`))),
    ledgers: h.ledgers.filter(
      (l) =>
        fits(nameOf(l)) &&
        (showInactive || l.isActive) &&
        inAmount(l.balance.today.amount, range, picked),
    ),
  });
  const listShown = heads[0] ? shownOf(heads[0]) : null;
  // (a ledger kept under another head and only listed here, Trading under Expense, isn't counted, as in the head's total)
  // the balance of what's listed together: the head's usual side adds (debit for Asset, credit for Liability), the
  // other takes off (an overdrawn bank), to the paisa
  const signed = (b: { amount: number; side: "debit" | "credit" }) =>
    b.side === usualSide(only) ? b.amount : -b.amount;
  const combined = listShown
    ? Math.round(
        ([...listShown.masters.map((m) => signed(m.total)), ...listShown.ledgers.filter((l) => l.head === only).map((l) => signed(l.balance.today))].reduce(
          (sum, v) => sum + v,
          0,
        )) * 100,
      ) / 100
    : null;

  return (
    <main className={`${PAGE} pb-16`}>
      {/* the Asset, Liability, Income or Expense page's head, as Stock's: an ivory card, its name, then its insights (its name is
          the page's heading) */}
      {/* (the list bar straight in the page, not in a box with the head, so it stays stuck down to the last tile) */}
          <div className="mt-3" />
          <PageHead
            name={t(`heads.${only}`)}
            // Income, Expense, Profit and Loss: the total at each month end from April (Profit and Loss: the result worked
            // out from everything); Asset and Liability: a pie of where the balance sits
            insights={
              only !== "asset" && only !== "liability" ? (
                <HeadMonths head={only} usual={usualSide(only)} />
              ) : (
                !overview.loadFailed && <HeadInsights head={heads[0]} loading={overview.loading} />
              )
            }
          />
          {/* how many accounts are listed and their balance together, then Show inactive, the balance range and the
              search */}
          <div className="mt-3" />
          <ListBar
              // how many accounts are listed, then their balance together (a minus before the ₹ when it's the other way)
              stats={[
                { value: listShown ? listShown.masters.length + listShown.ledgers.length : null, label: tb("countLabel") },
                {
                  value: combined === null ? null : Math.abs(combined),
                  label: tb("combined"),
                  prefix: combined !== null && combined < 0 ? "−₹" : "₹",
                },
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
              search={{ label: t("search"), value: search, onChange: setSearch, maxLength: 150 }}
            />
          <div className="mb-3" />

      {overview.loading ? (
        <p className="mt-16 flex items-center justify-center gap-2 text-ivory/70">
          <Spinner /> {t("loading")}
        </p>
      ) : overview.loadFailed ? (
        <p role="alert" className="mt-16 flex items-center justify-center gap-2">
          <CircleAlert className="size-4" aria-hidden /> {t("loadError")}
        </p>
      ) : (
        <div className="flex flex-col gap-8">
          {heads.map((h) => {
            // what the search (and the filters) leave
            const { masters, ledgers } = shownOf(h);
            return (
              <section key={h.head} aria-label={t(`heads.${h.head}`)}>


                {/* Asset, Liability, Income and Expense: the sub-groups under Ledger groups, each a tile as a sale order's */}
                {masters.length > 0 && (
                  <section aria-label={tb("groupsTitle")} className="mb-3">
                    <GroupHead name={tb("groupsTitle")} />
                    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {masters.map((m) => (
                        <GroupTile
                          key={m.key}
                          name={t(`masters.${m.key}`)}
                          accounts={m.ledgers}
                          href={MASTER_PAGE[m.key]}
                        />
                      ))}
                    </ul>
                  </section>
                )}

                {/* Asset, Liability, Income and Expense: the ledgers under their own heading */}
                {ledgers.length > 0 && <GroupHead name={tb("ledgersTitle")} />}
                {ledgers.length > 0 && (
                  <ul className={CARD_GRID}>
                    {/* sorted by the name as it reads in this language */}
                    {[...ledgers]
                      .sort((a, b) => nameOf(a).localeCompare(nameOf(b)))
                      .map((l) => (
                        <li key={l.id} className="min-w-0">
                          <AccountCard
                            oneLine
                            plainName
                            href={`/account/ledgers/${l.id}`}
                            name={nameOf(l)}
                            title={nameOf(l)}
                            inactive={!l.isActive}
                            // one the admin added, and whether it's still in use
                            tags={
                              <>
                                {l.custom && <CardTag>{t("added")}</CardTag>}
                                {!l.isActive && <CardTag strong>{t("inactive")}</CardTag>}
                              </>
                            }
                            amount={
                              <SignedAmount
                                balance={l.balance.today}
                                head={h.head}
                                className="font-heading text-xl font-bold leading-7"
                              />
                            }
                            postDated={
                              l.balance.postDated
                                ? t("postDated", {
                                    amount: postDatedText(l.balance.postDated, h.head),
                                  })
                                : null
                            }
                          />
                        </li>
                      ))}
                  </ul>
                )}

                {/* nothing left after the search or the filters */}
                {(needle !== "" || showInactive || range !== null) && masters.length + ledgers.length === 0 && (
                  <p className="py-8 text-center text-ivory/70">{t("noMatch")}</p>
                )}
              </section>
            );
          })}
        </div>
      )}
    </main>
  );
}
