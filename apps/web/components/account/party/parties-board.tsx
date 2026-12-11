"use client";

import { ArrowLeft, CircleAlert } from "lucide-react";
import Link from "~/components/ui/app-link";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { PAGE } from "~/components/ui/page-styles";
import { AmountRangeFilter, type AmountRange, inAmount } from "~/components/ui/amount-range-filter";
import { FilterPick, FilterToggle, ListBar } from "~/components/ui/list-bar";
import { PageHead } from "~/components/ui/page-head";
import { Spinner } from "~/components/ui/icons/spinner";
import { titleCase } from "~/lib/format";
import { useParties } from "~/providers/accounts";

import { postDatedText } from "../balance";
import { SignedAmount } from "../signed-amount";
import { CityPie } from "./city-pie";
import { PartyAccountTile } from "./party-account-tile";
import { PARTY_KINDS, partyLabel, type PartyType } from "./party-kinds";

// /account/debtor, /account/creditor, /account/debtor-creditor and /account/parties, admin only: the ledgers of one kind
// of party. The head (as Asset's): the group's name and its balance by town; the list bar: how many and their balance
// together, then Show inactive, a balance range, the place and a search over short name, name and phone; then a card
// per party (short name, phone and city on the left, its balance signed by its head on the right)
// opening its page. Parties are added where they belong, not here: in Parties, or while making a transaction
export function PartiesBoard({ type }: { type: PartyType }) {
  const t = useTranslations("accounts.party");
  const th = useTranslations("accounts.overview.heads");
  const kind = PARTY_KINDS[type];
  const [showInactive, setShowInactive] = useState(false);
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  // a city from the default addresses, or every place
  const [city, setCity] = useState<string | null>(null);

  // search once typing pauses
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), 250);
    return () => clearTimeout(timer);
  }, [typed]);

  const list = useParties({ master: kind.master, includeInactive: showInactive, search });
  // the places these parties are in, and the ones in the picked place
  const cities = [
    ...new Set((list.parties ?? []).map((p) => p.city).filter((c): c is string => !!c)),
  ].sort((a, b) => a.localeCompare(b));
  const tb = useTranslations("accounts.overview.listBar");
  // the balance range
  const [range, setRange] = useState<AmountRange | null>(null);
  const [picked, setPicked] = useState({ min: "", max: "" });
  const shown = (list.parties ?? []).filter(
    (p) => (city === null || p.city === city) && inAmount(p.balance.today.amount, range, picked),
  );
  // a balance the usual way for this group adds (what customers owe us, what we owe suppliers); the other way takes off
  const usual = kind.head === "asset" ? "debit" : "credit";
  const combined =
    Math.round(
      shown.reduce((sum, p) => sum + (p.balance.today.side === usual ? 1 : -1) * p.balance.today.amount, 0) * 100,
    ) / 100;

  return (
    <main className={`${PAGE} pb-16`}>
      {/* back to the head it sits under */}
      <Link
        href={`/account/${kind.head}`}
        className="inline-flex min-h-11 items-center gap-2 text-sm text-ivory/80 hover:text-ivory"
      >
        <ArrowLeft className="size-4" aria-hidden /> {th(kind.head)}
      </Link>

      {/* the head on an ivory card, as Asset's: the group's name, then its balance by town */}
      <div className="mt-1">
        <PageHead
          name={t(`titles.${type}`)}
          insights={!list.loadFailed && <CityPie parties={list.parties ?? []} usual={usual} loading={list.loading} />}
        />

      </div>

        {/* how many accounts are listed and their balance together, then Show inactive, the balance range, the place
            and the search */}
        <div className="mt-3" />
        <ListBar
          stats={[
            { value: list.loading ? null : shown.length, label: tb("countLabel") },
            {
              value: list.loading ? null : Math.abs(combined),
              label: tb("combined"),
              prefix: combined < 0 ? "−₹" : "₹",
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
              <FilterPick
                label={t("place")}
                allLabel={t("allPlaces")}
                value={city}
                options={cities.map((c) => ({ key: c, label: titleCase(c) }))}
                onPick={setCity}
              />
            </>
          }
          search={{ label: t("search"), value: typed, onChange: setTyped, maxLength: 150 }}
        />

      {/* the parties */}
      {list.loading ? (
        <p className="mt-16 flex items-center justify-center gap-2 text-ivory/70">
          <Spinner /> {t("loading")}
        </p>
      ) : list.loadFailed ? (
        <p role="alert" className="mt-16 flex items-center justify-center gap-2">
          <CircleAlert className="size-4" aria-hidden /> {t("loadError")}
        </p>
      ) : shown.length === 0 ? (
        // none yet: they're added in Entities → Parties
        <p className="mt-16 text-center text-ivory/70">
          {search || city || range ? (
            t("noMatch")
          ) : (
            <>
              {t(`empty.${type}`)}{" "}
              <Link
                href="/entities"
                className="font-semibold text-ivory underline underline-offset-4"
              >
                {t("addFirst")}
              </Link>
            </>
          )}
        </p>
      ) : (
        // a tile per party, as a ledger group's on Asset
        <ul className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((p) => (
            <PartyAccountTile
              key={p.id}
              label={partyLabel(p)}
              name={p.name}
              shortName={p.shortName}
              phone={p.phone}
              city={p.city}
              active={p.isActive}
              href={`${kind.path}/${p.id}`}
              amount={<SignedAmount balance={p.balance.today} head={kind.head} className="tabular font-semibold" />}
              postDated={
                p.balance.postDated
                  ? t("postDated", { amount: postDatedText(p.balance.postDated, kind.head) })
                  : null
              }
            />
          ))}
        </ul>
      )}
    </main>
  );
}
