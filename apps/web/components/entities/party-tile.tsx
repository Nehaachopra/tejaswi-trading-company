"use client";

import { MapPin, Phone } from "lucide-react";
import { useTranslations } from "next-intl";

import type { RouterOutputs } from "@repo/trpc/client";

import { partyLabel } from "../account/party/party-kinds";
import { EntityTile, TileLines } from "./group-parts";

export type PartyRow = RouterOutputs["accounts"]["party"]["list"][number];

// a party's tile: short name and every type it has (or none), full name, then phone and town
export function PartyTile({ p, onEdit }: { p: PartyRow; onEdit: () => void }) {
  const t = useTranslations("parties");
  const tf = useTranslations("accounts.party.form");
  return (
    <EntityTile
      active={p.isActive}
      title={partyLabel(p)}
      tags={(p.types.length ? p.types : (["none"] as const)).map((r) => tf(`types.${r}`))}
      inactiveLabel={t("inactive")}
      ledgerId={p.ledgerId}
      onEdit={onEdit}
    >
      {p.shortName && (
        <span className="block truncate text-sm" title={p.name}>
          {p.name}
        </span>
      )}
      <TileLines>
        {p.phone && (
          <span className="tabular flex items-center gap-1">
            <Phone className="size-3.5" aria-hidden /> +91 {p.phone}
          </span>
        )}
        {p.city && (
          <span className="flex min-w-0 items-center gap-1">
            <MapPin className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">{p.city}</span>
          </span>
        )}
        {!p.phone && !p.city && "—"}
      </TileLines>
    </EntityTile>
  );
}
