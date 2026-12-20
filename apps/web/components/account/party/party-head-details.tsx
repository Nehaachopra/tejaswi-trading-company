"use client";

import { MapPin, Phone } from "lucide-react";
import { useTranslations } from "next-intl";

import { titleCase } from "~/lib/format";

// the sub-groups whose ledgers belong to a party (its page head shows the party's details)
export const PARTY_GROUPS = ["debtors", "creditors", "employees", "rentPayable", "lenders", "agents", "parties"];

// a party's type chips, beside its name in a page head, as a picked customer shows them in a sale
export function PartyTypeChips({ types }: { types: readonly string[] }) {
  const tt = useTranslations("accounts.party.form.types");
  return (
    <>
      {(types.length ? types : ["none"]).map((r) => (
        <span key={r} className="shrink-0 rounded-control border border-current/40 px-1.5 py-0.5 text-xs">
          {tt(r as "none")}
        </span>
      ))}
    </>
  );
}

// under a party's name in a page head, as a picked customer shows them in a sale: the full name under a short one, then
// the phone and town
export function PartyHeadDetails({
  party,
}: {
  party: { name: string; shortName: string | null; phone: string | null; addresses: { isDefault: boolean; city: string | null }[] };
}) {
  const town = party.addresses.find((a) => a.isDefault)?.city ?? party.addresses[0]?.city ?? null;
  return (
    <span className="-mt-2 flex flex-col gap-0.5">
      {party.shortName && <span className="truncate text-sm">{titleCase(party.name.toLowerCase())}</span>}
      <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        {party.phone && (
          <span className="tabular inline-flex items-center gap-1 whitespace-nowrap">
            <Phone className="size-3.5" aria-hidden /> +91 {party.phone}
          </span>
        )}
        {town && (
          <span className="inline-flex min-w-0 items-center gap-1">
            <MapPin className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">{titleCase(town)}</span>
          </span>
        )}
      </span>
    </span>
  );
}
