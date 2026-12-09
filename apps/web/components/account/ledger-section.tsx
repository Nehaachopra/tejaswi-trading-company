"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { FilterPick, ListBar } from "~/components/ui/list-bar";
import { useLedgerStatement } from "~/providers/accounts";

import type { Balance, Head } from "./balance";
import { lastMonths, LedgerStatement, statementInput, useMonthName } from "./ledger-statement";

// a ledger page's lower part (a party's, a bank account's): the list bar (how many transactions, a month and a search
// over number and remarks), then the ledger headed by its name alone
export function LedgerSection({
  ledgerId,
  name,
  head,
  balance,
  details,
}: {
  details?: React.ReactNode;
  ledgerId: string;
  name: string;
  head: Head;
  balance: { today: Balance; postDated: Balance | null };
}) {
  const th = useTranslations("accounts.party.ledgerHead");
  const monthName = useMonthName();

  // a month, or every entry; the search once typing pauses
  const [month, setMonth] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), 250);
    return () => clearTimeout(timer);
  }, [typed]);

  // the same statement the ledger reads, for how many transactions it shows (its opening balance isn't one)
  const statement = useLedgerStatement(statementInput(ledgerId, month, search));
  const count = statement.statement?.lines.filter((l) => l.type !== "opening_balance").length ?? null;

  return (
    <>
      {/* how many transactions, then the month and the search */}
      <ListBar
        stats={[{ value: count, label: th("transactions") }]}
        filters={
          <FilterPick
            label={th("month")}
            allLabel={th("allMonths")}
            value={month}
            options={lastMonths().map((m) => ({ key: m, label: monthName(m) }))}
            onPick={setMonth}
          />
        }
        search={{ label: th("search"), value: typed, onChange: setTyped, maxLength: 50 }}
      />

      {/* the ledger, headed by its name alone */}
      <LedgerStatement ledgerId={ledgerId} name={name} head={head} balance={balance} filter={{ month, search }} details={details} />
    </>
  );
}
