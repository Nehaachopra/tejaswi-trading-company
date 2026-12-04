"use client";

import { useTranslations } from "next-intl";
import { useEffect, useId, useState } from "react";

import { fieldClass } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { capPhone } from "~/lib/number-words";
import { titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";
import { usePartyOwners, useSameNameCheck } from "~/providers/accounts";
import { trpc } from "~/trpc/client";
import { PHONE_PATTERN, type RouterOutputs } from "@repo/trpc/client";

import { PartyFace } from "../../transaction/pickers/party-finder";
import { fieldRow } from "../../transaction/shared/form-basics";
import type { PartyDraft } from "./party-fields";

type Match = RouterOutputs["accounts"]["party"]["nameCheck"]["sameInTown"][number];
type Found = NonNullable<RouterOutputs["accounts"]["party"]["nameCheck"]["phoneOwner"]>;
export type PickedLedger = NonNullable<RouterOutputs["accounts"]["ledger"]["picked"]>;

// a short name: capitals, digits, spaces and & . - (20 at most, parties.short_name)
const shortChars = (v: string) => v.toUpperCase().replace(/[^A-Z0-9 &.-]/g, "").slice(0, 20);

// before a party is saved: one already saved with the same name in the same town and no phone can't be told apart
// from it, so it asks first. Use them picks the saved one instead (`onUse`; without it, Go back); Add new needs a phone
// or a short name (`phoneOnly`: a phone, for a name kept on an order) to tell the new one apart, filled in from what was
// typed. `confirm` gives the party to save (with what was added there), or null to stop. `everyMatch` (Others): asked
// for any saved one with that name and town, a phone or not, unless a phone typed here tells them apart
export function useSameNameConfirm() {
  const sameNameCheck = useSameNameCheck();
  const utils = trpc.useUtils();
  const [asking, setAsking] = useState<{
    match: Match;
    draft: PartyDraft;
    phoneOnly: boolean;
    canUse: boolean;
    exceptId: string | null;
    answer: (d: PartyDraft | null, use?: string) => void;
  } | null>(null);

  async function confirm(
    d: PartyDraft,
    exceptId: string | null = null,
    options: { onUse?: (ledger: PickedLedger) => void; phoneOnly?: boolean; everyMatch?: boolean } = {},
  ): Promise<PartyDraft | null> {
    const address = d.addresses.find((a) => a.isDefault) ?? d.addresses[0];
    const name = d.name.trim();
    const city = address?.city.trim() ?? "";
    if (!name || !city) return d;
    // asked fresh each time (a party just added counts); one with a phone can already be told apart
    const found = await sameNameCheck({ name, city, exceptId }).catch(() => null);
    // (`everyMatch`: one with another phone than the one typed is told apart by it, never asked)
    const typed = d.phone.replace(/\D/g, "");
    const match = found?.sameInTown.find((m) => (options.everyMatch ? !typed || (m.phone ?? "").replace(/\D/g, "") === typed : !m.phone));
    if (!match) return d;
    const answered = await new Promise<{ d: PartyDraft | null; use?: string }>((resolve) =>
      setAsking({ match, draft: d, exceptId, phoneOnly: !!options.phoneOnly, canUse: !!options.onUse, answer: (r, use) => resolve({ d: r, use }) }),
    );
    // Use them: the saved one (or the one with the phone or short name typed) picked, as the list picks it
    if (answered.use && options.onUse) {
      const ledger = await utils.accounts.ledger.picked.fetch({ id: answered.use }).catch(() => null);
      if (ledger) options.onUse(ledger);
    }
    return answered.d;
  }

  const dialog = asking && (
    <SameNamePopup
      key={asking.match.ledgerId}
      match={asking.match}
      draft={asking.draft}
      phoneOnly={asking.phoneOnly}
      exceptId={asking.exceptId}
      canUse={asking.canUse}
      onUse={(ledgerId) => {
        asking.answer(null, asking.canUse ? ledgerId : undefined);
        setAsking(null);
      }}
      onAdd={(d) => {
        asking.answer(d);
        setAsking(null);
      }}
      onClose={() => {
        asking.answer(null);
        setAsking(null);
      }}
    />
  );
  return { confirm, dialog };
}

// the popup: the saved one as a pick shows it, then Phone and Short name (either tells the new one apart); Use them
// (or Go back) and Add new
function SameNamePopup({
  match,
  draft,
  phoneOnly,
  exceptId,
  canUse,
  onUse,
  onAdd,
  onClose,
}: {
  match: Match;
  draft: PartyDraft;
  phoneOnly: boolean;
  exceptId: string | null;
  canUse: boolean;
  onUse: (ledgerId: string) => void;
  onAdd: (d: PartyDraft) => void;
  onClose: () => void;
}) {
  const t = useTranslations("accounts.party.form.sameName");
  const tf = useTranslations("accounts.party.form");
  const titleId = useId();
  const phoneId = useId();
  const shortId = useId();
  const [phone, setPhone] = useState(draft.phone);
  const [shortName, setShortName] = useState(draft.shortName);
  const [tried, setTried] = useState(false);
  const phoneOk = PHONE_PATTERN.test(phone);
  const shortOk = !phoneOnly && shortName.trim() !== "";
  // a phone part-typed is wrong; otherwise either one is enough
  const phoneBad = phone !== "" && !phoneOk;
  const missing = !phoneOk && !shortOk;
  // who already has the phone (once whole) or the short name (once typing stops): told at once, never saved over
  const [shortAsked, setShortAsked] = useState(phoneOnly ? "" : shortName.trim());
  useEffect(() => {
    if (phoneOnly) return;
    const timer = setTimeout(() => setShortAsked(shortName.trim()), 300);
    return () => clearTimeout(timer);
  }, [shortName, phoneOnly]);
  const { phoneOwner, shortNameOwner } = usePartyOwners(phoneOk ? phone : "", shortOk ? shortAsked : "", exceptId);
  const phoneTaken = phoneOk && !!phoneOwner;
  const shortTaken = shortOk && !!shortNameOwner && shortAsked === shortName.trim();

  // Escape goes back, as a tap outside does
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function add() {
    setTried(true);
    if (missing || phoneBad || phoneTaken || shortTaken) return;
    onAdd({ ...draft, phone: phoneOk ? phone : draft.phone, shortName: phoneOnly ? draft.shortName : shortName.trim() });
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4">
      {/* the scrim: a tap on it goes back */}
      <button type="button" aria-label={t("back")} tabIndex={-1} onClick={onClose} className="absolute inset-0 bg-black/50" />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="on-ivory @container relative flex max-h-[92vh] w-full max-w-md flex-col gap-4 overflow-y-auto rounded-control bg-ivory p-6 text-chestnut"
      >
        <h2 id={titleId} className="font-heading text-2xl font-bold leading-tight">
          {t("savedTitle", { name: titleCase(match.name), city: titleCase(match.city ?? "") })}
        </h2>
        {/* the saved one, as a pick shows it */}
        <div className="rounded-control bg-chestnut/[0.06] px-4 py-3">
          <PartyFace name={match.name} shortName={match.shortName} types={match.types} phone={match.phone} city={match.city} />
        </div>
        <p className="text-sm">{t(phoneOnly ? "tellApartPhone" : "tellApart")}</p>
        {/* Phone and Short name, a row each (label left, box right): a problem's line under the box, then who has it */}
        <div className="flex flex-col gap-4">
          <div className={fieldRow}>
            <label htmlFor={phoneId} className="flex items-center">
              {tf("phoneRequired")}
            </label>
            <span className={cn("flex min-h-11 min-w-0 items-center gap-2 px-3", fieldClass(phoneTaken || (tried && (missing || phoneBad))))}>
              <span className="text-chestnut/70">+91</span>
              <input
                id={phoneId}
                autoFocus
                value={phone}
                inputMode="tel"
                onChange={(e) => setPhone(capPhone(e.target.value))}
                aria-invalid={phoneTaken || (tried && (missing || phoneBad)) || undefined}
                className="tabular min-w-0 flex-1 bg-transparent text-base outline-none"
              />
            </span>
            {phoneTaken ? (
              <FieldMessage className="mt-0">{t("phoneTaken")}</FieldMessage>
            ) : (
              tried && phoneBad && <FieldMessage className="mt-0">{tf("phoneBad")}</FieldMessage>
            )}
            {phoneTaken && <Owner found={phoneOwner} canUse={canUse} onUse={onUse} />}
          </div>
          {!phoneOnly && (
            <div className={fieldRow}>
              <label htmlFor={shortId} className="flex items-center">
                {t("shortName")}
              </label>
              <input
                id={shortId}
                value={shortName}
                maxLength={20}
                autoCapitalize="characters"
                onChange={(e) => setShortName(shortChars(e.target.value))}
                aria-invalid={shortTaken || (tried && missing) || undefined}
                className={cn("min-h-11 w-full min-w-0 px-3 text-base uppercase", fieldClass(shortTaken || (tried && missing)))}
              />
              {shortTaken && <FieldMessage className="mt-0">{t("shortNameTaken")}</FieldMessage>}
              {shortTaken && <Owner found={shortNameOwner} canUse={canUse} onUse={onUse} />}
            </div>
          )}
        </div>
        {tried && missing && <FieldMessage className="mt-0">{t(phoneOnly ? "needPhone" : "needOne")}</FieldMessage>}
        {/* Use them (or Go back), Add new: side by side, stacked on a phone */}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={() => onUse(match.ledgerId)}
            className="min-h-11 w-full rounded-control border border-chestnut/50 px-5 text-sm font-semibold hover:border-chestnut sm:w-auto"
          >
            {t(canUse ? "use" : "back")}
          </button>
          <button type="button" onClick={add} className="min-h-11 w-full rounded-control bg-chestnut px-5 text-sm font-semibold text-ivory sm:w-auto">
            {t("addNew")}
          </button>
        </div>
      </section>
    </div>
  );
}

// who already has the phone or short name typed: as a pick shows them, on the hover shade, with Use them to pick them
// (where there's nothing to pick, only who they are)
function Owner({ found, canUse, onUse }: { found: Found; canUse: boolean; onUse: (ledgerId: string) => void }) {
  const t = useTranslations("accounts.party.form.sameName");
  return (
    <div className="flex flex-col gap-2 rounded-control bg-chestnut/[0.05] px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
      <PartyFace name={found.name} shortName={found.shortName} types={found.types} phone={found.phone} city={found.city} />
      {canUse && (
        <button
          type="button"
          onClick={() => onUse(found.ledgerId)}
          className="min-h-10 w-full shrink-0 rounded-control border border-chestnut px-4 text-sm font-semibold sm:w-auto"
        >
          {t("use")}
        </button>
      )}
    </div>
  );
}
