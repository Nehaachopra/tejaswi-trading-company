"use client";

import { ArrowLeft, CircleAlert, Ellipsis, Pencil, Power } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { PageHead } from "~/components/ui/page-head";
import { HEAD_TAG, PAGE } from "~/components/ui/page-styles";
import { Menu, MenuItem } from "~/components/ui/menu";
import { Spinner } from "~/components/ui/icons/spinner";
import { toast } from "~/components/ui/toast";
import { useLedger, useLedgerActions } from "~/providers/accounts";

import { useLedgerName } from "./ledger-name";
import { LedgerSheet, type LedgerSheetFor } from "./ledger-sheet";
import { usualSide } from "./balance";
import { BalanceTrend } from "./balance-trend";
import { DeleteLedger } from "./delete-ledger";
import { LedgerSection } from "./ledger-section";

// /account/ledgers/[id], admin only, as a party's page: the head (name, month-end balance line, the ⋯ menu of a ledger the
// admin added), then the list bar (Transactions, Month, search) and its ledger
export function LedgerPage({ ledgerId }: { ledgerId: string }) {
  const t = useTranslations("accounts.overview");
  const { ledger, loading } = useLedger(ledgerId);
  const nameOf = useLedgerName();
  const tm = useTranslations("accounts.ledgerMenu");
  const tp = useTranslations("accounts.party");
  const { setActive, refreshAccounts } = useLedgerActions();
  const [sheet, setSheet] = useState<LedgerSheetFor | null>(null);

  // a ledger the admin added is made inactive only at a zero balance
  async function toggleActive(id: string, name: string, makeActive: boolean) {
    try {
      await setActive.mutateAsync({ id, isActive: makeActive });
      toast.success(tm(makeActive ? "toast.reactivated" : "toast.deactivated", { name }));
      refreshAccounts();
    } catch (err) {
      const code = (err as { data?: { code?: string } })?.data?.code;
      toast.error(
        tm(
          code === "PRECONDITION_FAILED"
            ? "errors.hasBalance"
            : code === undefined
              ? "errors.network"
              : "errors.failed",
        ),
      );
    }
  }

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
          {/* the head, as a party's page: its name (with Inactive), its balance at each month end as a line; a ledger the
              admin added keeps its ⋯ menu (rename, make inactive) on the right */}
          <PageHead
            name={nameOf(ledger)}
            tags={!ledger.isActive && <span className={HEAD_TAG}>{tp("inactive")}</span>}
            insights={<BalanceTrend ledgerId={ledger.id} usual={usualSide(ledger.head)} />}
            // the ⋯ menu of a ledger the admin added, then Delete (with why not under it; none for a built-in ledger)
            actions={
              <>
                <DeleteLedger
                  ledgerId={ledger.id}
                  name={nameOf(ledger)}
                  backTo={
                    ledger.masterKey
                      ? `/account/group/${ledger.masterKey}`
                      : `/account/${ledger.head}`
                  }
                />
                {ledger.custom && (
                  <Menu
                    plain
                    label={tm("label")}
                    triggerClassName="size-10 shrink-0"
                    trigger={<Ellipsis className="size-5" aria-hidden />}
                  >
                    {(close) => (
                      <>
                        <MenuItem
                          onClick={() => {
                            close();
                            setSheet({
                              kind: "rename",
                              id: ledger.id,
                              head: ledger.head,
                              name: ledger.name,
                              tdsType: ledger.tdsType === "professional" ? null : ledger.tdsType,
                            });
                          }}
                        >
                          <Pencil className="size-4" aria-hidden /> {tm("rename")}
                        </MenuItem>
                        <MenuItem
                          disabled={
                            ledger.isActive &&
                            (ledger.balance.today.amount !== 0 || !!ledger.balance.postDated)
                          }
                          onClick={() => {
                            close();
                            void toggleActive(ledger.id, ledger.name, !ledger.isActive);
                          }}
                          className="flex-wrap"
                        >
                          <Power className="size-4" aria-hidden />{" "}
                          {tm(ledger.isActive ? "deactivate" : "reactivate")}
                          {ledger.isActive &&
                            (ledger.balance.today.amount !== 0 || !!ledger.balance.postDated) && (
                              <span className="w-full pl-6 text-xs">{tm("hasBalance")}</span>
                            )}
                        </MenuItem>
                      </>
                    )}
                  </Menu>
                )}
              </>
            }
          />

          {/* the list bar, then its ledger */}
          <LedgerSection
            ledgerId={ledger.id}
            name={nameOf(ledger)}
            head={ledger.head}
            balance={ledger.balance}
          />
          <LedgerSheet open={sheet} onClose={() => setSheet(null)} />
        </div>
      )}
    </main>
  );
}
