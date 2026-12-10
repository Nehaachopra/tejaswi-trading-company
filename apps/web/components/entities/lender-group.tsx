"use client";

import { MapPin } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import type { RouterOutputs } from "@repo/trpc/client";

import { EntityTile, GroupHead, TILE_GRID, TileLines } from "./group-parts";
import { LenderEditPopup } from "./lender-edit-popup";
import { PartyTile, type PartyRow } from "./party-tile";

type Lender = RouterOutputs["accounts"]["lender"]["list"][number];

// the Lender group: everyone we took a loan from, under sub-headings Individual (people, who are parties), Bank and
// NBFC (apart from parties), each only when it has someone. A
// person's tile opens their party form, a bank's or NBFC's its own edit popup
// (`editId`: a bank or NBFC to open at once, from Edit details on its ledger page)
export function LenderGroup({
  people,
  lenders,
  onEditPerson,
  editId = null,
}: {
  people: PartyRow[];
  lenders: Lender[];
  onEditPerson: (p: PartyRow) => void;
  editId?: string | null;
}) {
  const t = useTranslations("lenders");
  const tl = useTranslations("transactions.loan");
  const tf = useTranslations("accounts.party.form");
  // the bank or NBFC being edited
  const [open, setOpen] = useState<Lender | null>(null);
  useEffect(() => {
    const lender = editId ? lenders.find((l) => l.id === editId) : undefined;
    if (lender) setOpen(lender);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editId]);

  const subs = [
    { key: "individual", rows: people.length },
    { key: "bank", rows: lenders.filter((l) => l.type === "bank").length },
    { key: "nbfc", rows: lenders.filter((l) => l.type === "nbfc").length },
  ].filter((s) => s.rows > 0);

  return (
    <section aria-label={tf("types.lender")}>
      <GroupHead name={tf("types.lender")} />
      {subs.length > 0 && (
        <div className="on-ivory flex flex-col gap-4 rounded-control">
          {subs.map((s) => (
            <div key={s.key} className="flex flex-col gap-2">
              {/* the sub-heading: Individual, Bank or NBFC */}
              <h3 className="px-1 text-xs font-semibold uppercase tracking-[0.08em] opacity-60">
                {tl(`lenders.${s.key}`)}
              </h3>
              <ul className={TILE_GRID}>
                {s.key === "individual"
                  ? people.map((p) => <PartyTile key={p.id} p={p} onEdit={() => onEditPerson(p)} />)
                  : lenders
                      .filter((l) => l.type === s.key)
                      .map((l) => (
                        <EntityTile
                          key={l.id}
                          active={l.isActive}
                          title={l.name}
                          inactiveLabel={t("inactive")}
                          ledgerId={l.ledgerId}
                          onEdit={() => setOpen(l)}
                        >
                          {/* its branch, with the location icon */}
                          <TileLines>
                            {l.branch ? (
                              <span className="flex min-w-0 items-center gap-1">
                                <MapPin className="size-3.5 shrink-0" aria-hidden />
                                <span className="truncate">{l.branch}</span>
                              </span>
                            ) : (
                              "—"
                            )}
                          </TileLines>
                        </EntityTile>
                      ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      {/* a bank's or NBFC's edit popup */}
      <LenderEditPopup lenderId={open?.id ?? null} onClose={() => setOpen(null)} />
    </section>
  );
}
