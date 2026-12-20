"use client";

import { ArrowLeft, CircleAlert, MapPin } from "lucide-react";
import Link from "~/components/ui/app-link";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { AmountRangeFilter, type AmountRange, inAmount } from "~/components/ui/amount-range-filter";
import { FilterPick, FilterToggle, ListBar } from "~/components/ui/list-bar";
import { PageHead } from "~/components/ui/page-head";
import { PAGE } from "~/components/ui/page-styles";
import { Spinner } from "~/components/ui/icons/spinner";
import { titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";
import { useLedgerGroup } from "~/providers/accounts";

import { AccountCard, CARD_GRID, CardTag } from "./account-card";
import { postDatedText, usualSide } from "./balance";
import { GroupMonths } from "./group-months";
import { useLedgerName } from "./ledger-name";
import { LedgerTile } from "./ledger-tile";
import { CityPie } from "./party/city-pie";
import { PartyAccountTile } from "./party/party-account-tile";
import { SignedAmount } from "./signed-amount";

type Group = "lenders" | "agents" | "rentPayable" | "employees" | "gstPayable" | "gstInput";

// the groups whose ledgers have no town (the built-in GST ledgers): their insights are the balance at each month end
// instead of a pie by town, and they have no Place filter. (Lenders: people have towns, banks and NBFCs none)
const NO_TOWN: Group[] = ["gstPayable", "gstInput"];

// /account/group/[master], admin only, laid out as Creditors': the head on an ivory card (the group's name, then its
// balance by town, or at each month end from 1 April when it has no towns); the list bar: how many and their balance
// together, then Show inactive, a balance range, the place and a search; then a tile per ledger opening its statement.
// They are added and changed in Entities, not here
export function GroupBoard({ master }: { master: Group }) {
  const t = useTranslations("accounts.overview");
  const tp = useTranslations("accounts.party");
  const tb = useTranslations("accounts.overview.listBar");
  const nameOf = useLedgerName();
  const group = useLedgerGroup(master);
  // every one of these sits under Liability, except GST under Asset
  const head = master === "gstInput" ? ("asset" as const) : ("liability" as const);
  const usual = usualSide(head);
  const hasTowns = !NO_TOWN.includes(master);

  // the filters: Show inactive, a balance range, a town, and a search over the name, a party's full name and phone
  const [showInactive, setShowInactive] = useState(false);
  const [range, setRange] = useState<AmountRange | null>(null);
  const [picked, setPicked] = useState({ min: "", max: "" });
  const [city, setCity] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const needle = search.trim().toLowerCase();

  // the towns these ledgers are in
  const cities = [...new Set(group.ledgers.map((l) => l.city).filter((c): c is string => !!c))].sort((a, b) =>
    a.localeCompare(b),
  );
  const shown = group.ledgers.filter(
    (l) =>
      (showInactive || l.isActive) &&
      (city === null || l.city === city) &&
      inAmount(l.balance.today.amount, range, picked) &&
      (needle === "" || [nameOf(l), l.fullName ?? "", l.phone ?? ""].some((v) => v.toLowerCase().includes(needle))),
  );
  // their balance together: the usual way for the head adds, the other way takes off, to the paisa
  const combined =
    Math.round(
      shown.reduce((sum, l) => sum + (l.balance.today.side === usual ? 1 : -1) * l.balance.today.amount, 0) * 100,
    ) / 100;

  return (
    <main className={`${PAGE} pb-16`}>
      {/* back to the head it sits under */}
      <Link
        href={`/account/${head}`}
        className="inline-flex min-h-11 items-center gap-2 text-sm text-ivory/80 hover:text-ivory"
      >
        <ArrowLeft className="size-4" aria-hidden /> {t(`heads.${head}`)}
      </Link>

      {/* the head on an ivory card: the group's name, then its balance by town or at each month end */}
      <div className="mt-1">
        <PageHead
          name={t(`masters.${master}`)}
          insights={
            !group.loadFailed &&
            (hasTowns ? (
              <CityPie parties={group.ledgers} usual={usual} loading={group.loading} />
            ) : (
              <GroupMonths master={master} usual={usual} />
            ))
          }
        />
      </div>

      {/* how many accounts are listed and their balance together, then Show inactive, the balance range, the place and
          the search */}
      <div className="mt-3" />
      <ListBar
        stats={[
          { value: group.loading ? null : shown.length, label: tb("countLabel") },
          {
            value: group.loading ? null : Math.abs(combined),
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
            {hasTowns && (
              <FilterPick
                label={tp("place")}
                allLabel={tp("allPlaces")}
                value={city}
                options={cities.map((c) => ({ key: c, label: titleCase(c) }))}
                onPick={setCity}
              />
            )}
          </>
        }
        search={{
          label: hasTowns ? tp("search") : t("searchName"),
          value: search,
          onChange: setSearch,
          maxLength: 150,
        }}
      />

      {/* the ledgers */}
      {group.loading ? (
        <p className="mt-16 flex items-center justify-center gap-2 text-ivory/70">
          <Spinner /> {t("loading")}
        </p>
      ) : group.loadFailed ? (
        <p role="alert" className="mt-16 flex items-center justify-center gap-2">
          <CircleAlert className="size-4" aria-hidden /> {t("loadError")}
        </p>
      ) : shown.length === 0 ? (
        <p className="mt-16 text-center text-ivory/70">
          {needle || city || range ? t("noMatch") : t("ledgers", { count: 0 })}
        </p>
      ) : (
        // by name; GST payable and GST keep the server's order (output GST, then reverse charge; CGST, SGST, IGST). A
        // ledger with details (a party's full name, phone or town; a bank loan's bank and branch) is a tile, as Creditors'; one with none (a bank loan,
        // a GST ledger) a row, as Capital and Drawings on Liability
        (() => {
          const sorted = [...shown].sort((a, b) =>
            master === "gstPayable" || master === "gstInput" ? 0 : nameOf(a).localeCompare(nameOf(b)),
          );
          // a party's full name under its short name, when they differ
          const fullOf = (l: (typeof shown)[number]) =>
            l.fullName && titleCase(l.fullName.toLowerCase()) !== nameOf(l) ? l.fullName : null;
          const detailed = (l: (typeof shown)[number]) => !!(fullOf(l) || l.phone || l.city || l.lender);
          const tiles = sorted.filter(detailed);
          const rows = sorted.filter((l) => !detailed(l));
          const postDated = (l: (typeof shown)[number]) =>
            l.balance.postDated ? t("postDated", { amount: postDatedText(l.balance.postDated, head) }) : null;
          return (
            <>
              {tiles.length > 0 && (
                <ul className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {tiles.map((l) => {
                    // a bank loan: the bank or NBFC's name, its branch under it with the location icon (as in Entities)
                    if (l.lender)
                      return (
                        <LedgerTile
                          key={l.id}
                          label={l.lender.name}
                          title={l.lender.name}
                          active={l.isActive}
                          inactiveLabel={tp("inactive")}
                          href={`/account/ledgers/${l.id}`}
                          amount={<SignedAmount balance={l.balance.today} head={head} className="tabular font-semibold" />}
                          postDated={postDated(l)}
                          details={
                            <span className="flex min-w-0 items-center gap-1 text-xs opacity-70">
                              {l.lender.branch ? (
                                <>
                                  <MapPin className="size-3 shrink-0" aria-hidden />
                                  <span className="truncate">{l.lender.branch}</span>
                                </>
                              ) : (
                                "—"
                              )}
                            </span>
                          }
                        />
                      );
                    const full = fullOf(l);
                    return (
                      <PartyAccountTile
                        key={l.id}
                        label={nameOf(l)}
                        name={full ?? nameOf(l)}
                        shortName={full ? nameOf(l) : null}
                        phone={l.phone}
                        city={l.city}
                        active={l.isActive}
                        href={`/account/ledgers/${l.id}`}
                        amount={<SignedAmount balance={l.balance.today} head={head} className="tabular font-semibold" />}
                        postDated={postDated(l)}
                      />
                    );
                  })}
                </ul>
              )}
              {rows.length > 0 && (
                <ul className={cn("mt-2", CARD_GRID, tiles.length > 0 && "mt-3")}>
                  {rows.map((l) => (
                    <li key={l.id} className="min-w-0">
                      <AccountCard
                        oneLine
                        plainName
                        href={`/account/ledgers/${l.id}`}
                        name={nameOf(l)}
                        title={nameOf(l)}
                        inactive={!l.isActive}
                        tags={!l.isActive && <CardTag strong>{t("inactive")}</CardTag>}
                        amount={
                          <SignedAmount
                            balance={l.balance.today}
                            head={head}
                            className="font-heading text-xl font-bold leading-7"
                          />
                        }
                        postDated={postDated(l)}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </>
          );
        })()
      )}
    </main>
  );
}
