"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { useBankName } from "~/lib/bank-names";
import type { useBanks } from "~/providers/accounts";

import { BankPopup } from "./bank-popup";
import { EntityTile, GROUP_CARD, GroupHead, TileLines } from "./group-parts";

type Bank = ReturnType<typeof useBanks>["banks"][number];

// the Bank accounts group: our own accounts, + Add bank account beside its heading, a tile per account (the bank, then
// its last digits and type); tapping one opens its edit popup
// (`editId`: an account to open at once, from Edit details on its ledger page)
export function BankAccountsGroup({ banks, editId = null }: { banks: Bank[]; editId?: string | null }) {
  const tb = useTranslations("accounts.bank");
  const bankName = useBankName();
  // the popup: a new account, or the one being edited
  const [open, setOpen] = useState<string | "new" | null>(null);
  useEffect(() => {
    if (editId) setOpen(editId);
  }, [editId]);

  return (
    <section aria-label={tb("title")}>
      <GroupHead name={tb("title")} add={{ label: tb("add"), onClick: () => setOpen("new") }} />
      {banks.length > 0 && (
        <ul className={GROUP_CARD}>
          {banks.map((b) => (
            <EntityTile
              key={b.id}
              active={b.isActive}
              title={bankName(b.bankName)}
              inactiveLabel={tb("inactive")}
              ledgerId={b.ledgerId}
              onEdit={() => setOpen(b.id)}
            >
              {/* its last digits and type */}
              <TileLines>
                <span className="tabular">••{b.last4}</span>
                <span className="truncate">{tb(`form.types.${b.accountType}`)}</span>
              </TileLines>
            </EntityTile>
          ))}
        </ul>
      )}

      {/* + Add bank account's popup, or an account's edit */}
      <BankPopup bankId={open} onClose={() => setOpen(null)} />
    </section>
  );
}
