"use client";

import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { SubmitButton } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { Spinner } from "~/components/ui/icons/spinner";
import { Sheet } from "~/components/ui/sheet";
import { rupees } from "~/lib/format";
import { cn } from "~/lib/utils";
import { useLandlordPlaces } from "~/providers/entities";

import { indiaDay } from "../../account/balance";
import { SECTION_TITLE, upiKey } from "../../account/party/party-fields";
import type { PlaceRow, PlacesEdit } from "./pending-entity";
import { emptyPlace, type PlaceDraft, placeInput, placeOk, placeProblems, RentDetailsFields, useTakenPlaceNames } from "./rent-details-fields";

// a row changed from how it was saved
const changed = (r: PlaceRow) => r.saved !== null && JSON.stringify(r.saved) !== JSON.stringify(r.draft);

// a picked landlord's Edit rent details, as a popup: the godowns and offices rented from them as a table (the name, Godown
// or Office under it, the rent for a month, ›), + Place at its end. › opens that place's Rent details (the same part as
// a new landlord's), + Place an empty one; Save place takes it back to the table, marked Edited or New. Done hands the
// changes back, saved only with the entry (`pending`: the table as it was left). A landlord added in this entry
// (`landlordId` null) has none saved: its places (`pending`) are all new, so no row is marked
export function RentDetailsForm({
  landlordId,
  name,
  pending,
  onClose,
  onDone,
}: {
  landlordId: string | null;
  name: string;
  pending: PlacesEdit | null;
  onClose: () => void;
  onDone: (edit: PlacesEdit | null) => void;
}) {
  const t = useTranslations("accounts.party.form");
  const { places, loadFailed } = useLandlordPlaces(pending ? null : landlordId);

  // the saved places, as rows to start from (or the table as it was left)
  const start: PlaceRow[] | null = pending
    ? pending.rows
    : places
      ? places.map((p) => {
          const draft: PlaceDraft = {
            type: p.type,
            name: p.name,
            monthlyRent: p.monthlyRent == null ? "" : String(p.monthlyRent),
            every: p.rentTimingInMonths,
            usedFrom: p.usedFrom ? indiaDay(p.usedFrom) : "",
            deposit: p.securityDeposit == null ? "" : String(p.securityDeposit),
          };
          return { key: p.id, id: p.id, saved: draft, draft };
        })
      : null;

  return (
    <Sheet popup open title={name} closeLabel={t("close")} onClose={onClose}>
      {start ? (
        <PlacesBody start={start} fresh={landlordId === null} onDone={onDone} onClose={onClose} />
      ) : loadFailed ? (
        <FieldMessage className="px-5 py-8">{t("errors.network")}</FieldMessage>
      ) : (
        <p className="flex justify-center py-16 text-chestnut/70">
          <Spinner />
        </p>
      )}
    </Sheet>
  );
}

// the table, or one place's Rent details, started once from the saved places
function PlacesBody({
  start,
  fresh,
  onDone,
  onClose,
}: {
  start: PlaceRow[];
  fresh: boolean;
  onDone: (edit: PlacesEdit | null) => void;
  onClose: () => void;
}) {
  const tp = useTranslations("transactions.other.partyForm");
  const to = useTranslations("transactions.other");
  const [rows, setRows] = useState<PlaceRow[]>(start);
  // the place open (a row's key, or a new one's) and its fields as typed; null: the table
  const [open, setOpen] = useState<{ key: string; id: string | null; draft: PlaceDraft } | null>(null);
  const [tried, setTried] = useState(false);

  // the open place's name can't be another godown's or office's, nor one typed for another row here
  const today = indiaDay(new Date());
  const others = rows.filter((r) => r.key !== open?.key).map((r) => r.draft.name);
  const taken = useTakenPlaceNames(open?.id ?? null, others);
  const bad = open ? placeProblems(open.draft, taken, today) : null;

  const openRow = (r: PlaceRow) => {
    setTried(false);
    setOpen({ key: r.key, id: r.id, draft: r.draft });
  };
  const openNew = () => {
    setTried(false);
    setOpen({ key: upiKey(), id: null, draft: emptyPlace() });
  };

  // Save place: back to the table with it (a new one added at the end); Done: the changes handed back
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (open) {
      setTried(true);
      if (!bad || !placeOk(bad)) return;
      setRows((all) =>
        all.some((r) => r.key === open.key)
          ? all.map((r) => (r.key === open.key ? { ...r, draft: open.draft } : r))
          : [...all, { key: open.key, id: null, saved: null, draft: open.draft }],
      );
      setOpen(null);
      return;
    }
    const edits = rows.filter((r) => r.id !== null && changed(r)).map((r) => ({ id: r.id!, place: placeInput(r.draft) }));
    const added = rows.filter((r) => r.id === null).map((r) => placeInput(r.draft));
    onDone(edits.length === 0 && added.length === 0 ? null : { input: { edits, added }, rows });
    onClose();
  }

  return (
    <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
      <div className="@container flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 pb-5">
        {open ? (
          <>
            {/* one place's Rent details, with ‹ back to the table */}
            <button
              type="button"
              autoFocus
              onClick={() => setOpen(null)}
              className="flex min-h-12 w-full items-center gap-1.5 border-b border-chestnut/15 text-left text-sm font-semibold"
            >
              <ChevronLeft className="size-5 shrink-0" aria-hidden />
              {tp("rent")}
            </button>
            <h3 className={cn(SECTION_TITLE, "pt-2")}>{open.id === null && !rows.some((r) => r.key === open.key) ? tp("newPlace") : open.draft.name || tp("newPlace")}</h3>
            <RentDetailsFields
              place={open.draft}
              onChange={(patch) => setOpen((o) => (o ? { ...o, draft: { ...o.draft, ...patch } } : o))}
              bad={bad!}
              tried={tried}
              today={today}
            />
          </>
        ) : (
          <>
            {/* the table: each place, its rent for a month, › to open it; + Place at the end */}
            <h3 className={cn(SECTION_TITLE, "pt-4")}>{tp("rent")}</h3>
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-chestnut/20 text-left text-xs font-semibold text-chestnut/70">
                  <th className="py-1.5 font-semibold">{tp("place")}</th>
                  <th className="py-1.5 text-right font-semibold">{tp("rentPerMonth")}</th>
                  <th className="w-12" aria-label={tp("open")} />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key} className="border-b border-chestnut/10">
                    <td className="py-2">
                      <span className="flex flex-wrap items-baseline gap-x-2">
                        <span className="font-semibold">{r.draft.name}</span>
                        {!fresh && (r.id === null || changed(r)) && (
                          <span className="text-xs font-semibold text-mustard">{to(r.id === null ? "newTag" : "editedTag")}</span>
                        )}
                      </span>
                      {r.draft.type && <span className="block text-xs text-chestnut/70">{tp(`places.${r.draft.type}`)}</span>}
                    </td>
                    <td className="tabular whitespace-nowrap py-2 pr-1 text-right font-semibold">
                      {r.draft.monthlyRent ? rupees(Number(r.draft.monthlyRent)) : "—"}
                    </td>
                    <td className="py-2 text-right">
                      <button
                        type="button"
                        onClick={() => openRow(r)}
                        aria-label={`${tp("open")} ${r.draft.name}`}
                        className="grid size-11 place-items-center rounded-control hover:bg-chestnut/[0.06]"
                      >
                        <ChevronRight className="size-5" aria-hidden />
                      </button>
                    </td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={3} className="py-4 text-chestnut/70">
                      {tp("noPlaces")}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            <button
              type="button"
              onClick={openNew}
              className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-control border border-chestnut/50 px-4 text-sm font-semibold hover:border-chestnut sm:w-auto sm:self-start"
            >
              <Plus className="size-4" aria-hidden />
              {tp("addPlace")}
            </button>
          </>
        )}
      </div>

      {/* Save place on a place (what's missing in one line under it), Done on the table */}
      <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
        <SubmitButton busy={false}>{open ? tp("savePlace") : tp("done")}</SubmitButton>
        {open && tried && bad && !placeOk(bad) && <FieldMessage className="mt-0">{tp("fillPlace")}</FieldMessage>}
      </footer>
    </form>
  );
}
