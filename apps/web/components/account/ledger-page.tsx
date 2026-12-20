"use client";

import { ArrowLeft, CircleAlert, Pencil } from "lucide-react";
import Link from "~/components/ui/app-link";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { PageHead } from "~/components/ui/page-head";
import { HEAD_TAG, MAIN_ON_IVORY, PAGE } from "~/components/ui/page-styles";
import { Spinner } from "~/components/ui/icons/spinner";
import { useLedger, useParty } from "~/providers/accounts";

import { useLedgerName } from "./ledger-name";
import { PARTY_GROUPS, PartyHeadDetails, PartyTypeChips } from "./party/party-head-details";
import { usualSide } from "./balance";
import { BalanceTrend } from "./balance-trend";
import { DeleteLedger } from "./delete-ledger";
import { LedgerEditPopup } from "./ledger-edit-popup";
import { LedgerSection } from "./ledger-section";

// the groups whose ledgers open this page and whose person, bank or NBFC is edited in Entities
const EDITED_IN_ENTITIES = ["employees", "agents", "rentPayable", "lenders"];

// /account/ledgers/[id], admin only, as a party's page: the head (name, month-end balance line, Edit details and
// Delete), then the list bar (Transactions, Month, search) and its ledger
export function LedgerPage({ ledgerId }: { ledgerId: string }) {
  const t = useTranslations("accounts.overview");
  const { ledger, loading } = useLedger(ledgerId);
  const nameOf = useLedgerName();
  const tp = useTranslations("accounts.party");
  const th = useTranslations("accounts.party.ledgerHead");
  // the edit popup of a ledger the admin added
  const [editing, setEditing] = useState(false);
  // a party's ledger: the party, for its details in the head
  const partyId = ledger?.referenceId && ledger.masterKey && PARTY_GROUPS.includes(ledger.masterKey) ? ledger.referenceId : null;
  const { party } = useParty(partyId ?? "", partyId !== null);

  return (
    <main className={`${PAGE} pb-16`}>
      {/* back to the ledger's head */}
      <Link
        href={ledger ? `/account/${ledger.head}` : "/account"}
        className="inline-flex min-h-11 items-center gap-2 text-sm text-ivory/80 hover:text-ivory"
      >
        <ArrowLeft className="size-4" aria-hidden />{" "}
        {ledger ? t(`heads.${ledger.head}`) : t("title")}
      </Link>

      {loading ? (
        <p className="mt-16 flex items-center justify-center gap-2 text-ivory/70">
          <Spinner />
        </p>
      ) : !ledger ? (
        <p role="alert" className="mt-16 flex items-center justify-center gap-2">
          <CircleAlert className="size-4" aria-hidden /> {t("loadError")}
        </p>
      ) : (
        <div className="mt-1 flex flex-col gap-3">
          {/* the head, as a party's page: its name (with Inactive), its balance at each month end as a line, then Edit
              details and Delete */}
          <PageHead
            name={nameOf(ledger)}
            tags={
              <>
                {party && <PartyTypeChips types={party.types} />}
                {!ledger.isActive && <span className={HEAD_TAG}>{tp("inactive")}</span>}
              </>
            }
            // a party's: its details under the name, as a picked customer shows them in a sale
            details={party ? <PartyHeadDetails party={party} /> : undefined}
            insights={<BalanceTrend ledgerId={ledger.id} usual={usualSide(ledger.head)} />}
            actions={
              <>
                {/* Edit details: a ledger the admin added in its own popup (name; TDS, Balance, Active); one whose person,
                    bank or NBFC is edited in Entities (employees, agents, landlords, lenders, bank loans) there */}
                {ledger.custom ? (
                  <button type="button" onClick={() => setEditing(true)} className={MAIN_ON_IVORY}>
                    <Pencil className="size-4" aria-hidden /> {th("edit")}
                  </button>
                ) : (
                  ledger.referenceId &&
                  ledger.masterKey &&
                  EDITED_IN_ENTITIES.includes(ledger.masterKey) && (
                    <Link href={`/entities?edit=${ledger.referenceId}`} className={MAIN_ON_IVORY}>
                      <Pencil className="size-4" aria-hidden /> {th("edit")}
                    </Link>
                  )
                )}
                {/* Delete, with why not under it (none for a built-in ledger or one with transactions) */}
                <DeleteLedger
                  ledgerId={ledger.id}
                  name={nameOf(ledger)}
                  backTo={ledger.masterKey ? `/account/group/${ledger.masterKey}` : `/account/${ledger.head}`}
                />
              </>
            }
          />

          {/* the list bar, then its ledger */}
          <LedgerSection ledgerId={ledger.id} name={nameOf(ledger)} head={ledger.head} balance={ledger.balance} />
          {ledger.custom && <LedgerEditPopup ledger={ledger} open={editing} onClose={() => setEditing(false)} />}
        </div>
      )}
    </main>
  );
}
