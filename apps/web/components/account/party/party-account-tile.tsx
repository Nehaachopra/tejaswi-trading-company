"use client";

import { MapPin, Phone } from "lucide-react";
import { useTranslations } from "next-intl";

import { titleCase } from "~/lib/format";

import { LedgerTile } from "../ledger-tile";

// a party's tile on a ledger group page: the shared ledger tile with the full name under a short one, phone and town
export function PartyAccountTile({
  label,
  name,
  shortName,
  phone,
  city,
  active,
  amount,
  postDated,
  href,
}: {
  // what they're called on the tile: the short name, else the name
  label: string;
  name: string;
  shortName: string | null;
  phone: string | null;
  city: string | null;
  active: boolean;
  amount: React.ReactNode;
  postDated: string | null;
  href: string;
}) {
  const t = useTranslations("accounts.party");
  return (
    <LedgerTile
      label={label}
      title={name}
      active={active}
      inactiveLabel={t("inactive")}
      amount={amount}
      postDated={postDated}
      href={href}
      details={
        <>
          {shortName && <span className="truncate text-sm">{titleCase(name.toLowerCase())}</span>}
          <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs opacity-70">
            {phone && (
              <span className="tabular inline-flex items-center gap-1 whitespace-nowrap">
                <Phone className="size-3" aria-hidden /> +91 {phone}
              </span>
            )}
            {city && (
              <span className="inline-flex min-w-0 items-center gap-1">
                <MapPin className="size-3 shrink-0" aria-hidden />
                <span className="truncate">{titleCase(city)}</span>
              </span>
            )}
            {!phone && !city && "—"}
          </span>
        </>
      }
    />
  );
}
