"use client";

import { ArrowLeft, CircleAlert, MapPin, Pencil, Phone } from "lucide-react";
import Link from "~/components/ui/app-link";
import { useTranslations } from "next-intl";

import { PageHead } from "~/components/ui/page-head";
import { HEAD_TAG, MAIN_ON_IVORY, PAGE } from "~/components/ui/page-styles";
import { Spinner } from "~/components/ui/icons/spinner";
import { titleCase } from "~/lib/format";
import { useParty } from "~/providers/accounts";

import { BalanceTrend } from "../balance-trend";
import { DeleteLedger } from "../delete-ledger";
import { LedgerSection } from "../ledger-section";
import { kindOf, PARTY_KINDS, partyLabel, type PartyType } from "./party-kinds";

// a party's page in Accounts, admin only. The head (as a ledger group's): its name with Inactive, the full name under a
// short one, phone and town; its balance at each month end from 1 April as a line; Edit details, which opens its edit form in
// Entities. Then the list bar: how many transactions, a month and a search over number and remarks; then its ledger
export function PartyPage({ partyId, type }: { partyId: string; type: PartyType }) {
  const t = useTranslations("accounts.party");
  const th = useTranslations("accounts.party.ledgerHead");
  const read = useParty(partyId);
  const list = read.party ? kindOf(read.party.types) : type;
  const kind = PARTY_KINDS[list];
  return (
    <main className={`${PAGE} pb-16`}>
      {/* back to its list */}
      <Link
        href={kind.path}
        className="inline-flex min-h-11 items-center gap-2 text-sm text-ivory/80 hover:text-ivory"
      >
        <ArrowLeft className="size-4" aria-hidden /> {t(`titles.${list}`)}
      </Link>

      {read.loading ? (
        <p className="mt-16 flex items-center justify-center gap-2 text-ivory/70">
          <Spinner />
        </p>
      ) : !read.party ? (
        <p role="alert" className="mt-16 flex items-center justify-center gap-2">
          <CircleAlert className="size-4" aria-hidden />{" "}
          {read.notFound ? t("errors.gone") : t("loadError")}
        </p>
      ) : (
        (() => {
          const p = read.party;
          const town = p.addresses.find((a) => a.isDefault)?.city ?? p.addresses[0]?.city ?? null;
          return (
            <div className="mt-1 flex flex-col gap-3">
              {/* the head: name and details, the 5-day balance line, Edit details */}
              <PageHead
                name={partyLabel(p)}
                tags={!p.isActive && <span className={HEAD_TAG}>{t("inactive")}</span>}
                details={
                  <span className="-mt-2 flex flex-col gap-0.5">
                    {p.shortName && <span className="truncate text-sm">{titleCase(p.name.toLowerCase())}</span>}
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs opacity-70">
                      {p.phone && (
                        <span className="tabular inline-flex items-center gap-1 whitespace-nowrap">
                          <Phone className="size-3" aria-hidden /> +91 {p.phone}
                        </span>
                      )}
                      {town && (
                        <span className="inline-flex min-w-0 items-center gap-1">
                          <MapPin className="size-3 shrink-0" aria-hidden />
                          <span className="truncate">{titleCase(town)}</span>
                        </span>
                      )}
                    </span>
                  </span>
                }
                insights={<BalanceTrend ledgerId={p.ledgerId} usual={kind.head === "asset" ? "debit" : "credit"} />}
                // Edit details, then Delete (with why not under it)
                actions={
                  <>
                    <Link href={`/entities?edit=${p.id}`} className={MAIN_ON_IVORY}>
                      <Pencil className="size-4" aria-hidden /> {th("edit")}
                    </Link>
                    <DeleteLedger ledgerId={p.ledgerId} name={partyLabel(p)} backTo={kind.path} />
                  </>
                }
              />

              {/* the list bar, then its ledger */}
              <LedgerSection ledgerId={p.ledgerId} name={partyLabel(p)} head={kind.head} balance={p.balance} />
            </div>
          );
        })()
      )}
    </main>
  );
}
