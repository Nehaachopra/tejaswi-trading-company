"use client";

import { MapPin, Phone } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { titleCase } from "~/lib/format";
import { usePickableLedgers } from "~/providers/accounts";

import { partyLabel } from "../../account/party/party-kinds";
import type { Pickable, ReceiptKind } from "./ledger-picker";

// a phone as shown everywhere: with its country code
export const withCode = (phone: string) => `+91 ${phone}`;

// a party ledger as a pick shows it, to tell people apart: short name (or full name) with its type beside it, the
// full name under it, then phone and town (never its balance)
export function PartyPick({
  party,
  scrollChips,
  aside,
}: {
  ledger: Pickable;
  party: NonNullable<Pickable["party"]>;
  scrollChips?: boolean;
  aside?: React.ReactNode;
}) {
  return (
    <PartyFace
      name={party.name}
      shortName={party.shortName}
      types={party.types}
      phone={party.phone}
      city={party.city}
      scrollChips={scrollChips}
      aside={aside}
    />
  );
}

// a party as a pick shows it, from its details alone (someone new, typed on the form, shows the same)
export function PartyFace({
  name,
  shortName,
  types,
  phone,
  city,
  labels,
  head,
  tag,
  scrollChips = false,
  aside,
}: {
  // the chips beside the name, scrolling sideways when too many (receipt, Others, sale, purchase)
  scrollChips?: boolean;
  // with scrolling chips: what's due (or in advance) at the end of the name's line
  aside?: React.ReactNode;
  // a chip set apart after its Type: "New" on one just added (Others)
  tag?: string;
  // a chip after the rest: the Type its ledger sits under (Others' picked account: Liability, Asset…)
  head?: string;
  name: string;
  shortName: string | null;
  types: readonly string[];
  phone: string | null;
  city: string | null;
  // the chips' words in place of its types (an Others entry shows the master its ledger sits under)
  labels?: string[];
}) {
  const tt = useTranslations("accounts.party.form.types");
  const chips = [
    ...(labels ?? (types.length ? types : ["none"]).map((r) => tt(r as "none"))),
    ...(head ? [head] : []),
  ];
  // its chips: its types (or labels), the head, then "New" set apart
  const chipRow = (
    <>
      {chips.map((c) => (
        <span key={c} className="shrink-0 rounded-control border border-current/40 px-1.5 py-0.5 text-xs">
          {c}
        </span>
      ))}
      {tag && <span className="ml-2 shrink-0 rounded-control border border-current/40 px-1.5 py-0.5 text-xs">{tag}</span>}
    </>
  );
  const label = partyLabel({ shortName: shortName || null, name });
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      {/* the short name with its chips beside it (too many to fit: they scroll sideways, as a product card's pack
          sizes) and what's due on the right; then the full name, phone and town */}
      {scrollChips ? (
        <span className="flex min-w-0 items-center gap-2">
          <span className="max-w-[60%] shrink-0 truncate font-heading text-base font-bold">{label}</span>
          <span className="flex min-w-0 touch-pan-x items-center gap-1.5 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden flex-1">{chipRow}</span>
          {aside}
        </span>
      ) : (
      <span className="flex items-center gap-2">
        <span className="min-w-0 truncate font-heading text-base font-bold">{label}</span>
        {chips.map((c) => (
          <span key={c} className="shrink-0 rounded-control border border-current/40 px-1.5 py-0.5 text-xs">
            {c}
          </span>
        ))}
        {/* (something just added: "New" after its Type, set apart) */}
        {tag && <span className="ml-2 shrink-0 rounded-control border border-current/40 px-1.5 py-0.5 text-xs">{tag}</span>}
      </span>
      )}
      {shortName && <span className="truncate text-sm">{titleCase(name)}</span>}
      <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        {phone && (
          <span className="tabular flex items-center gap-1">
            <Phone className="size-3.5" aria-hidden /> {withCode(phone)}
          </span>
        )}
        {city && (
          <span className="flex items-center gap-1">
            <MapPin className="size-3.5" aria-hidden /> {titleCase(city)}
          </span>
        )}
      </span>
    </span>
  );
}

// the parties already added with a phone (once all 10 digits are in)
export function usePhoneMatches(phone: string, receiptKind: ReceiptKind) {
  const ready = phone.length === 10;
  const found = usePickableLedgers({ purpose: "receipt", receiptKind, search: phone }, ready);
  return ready ? (found.ledgers ?? []).filter((l) => l.party?.phone === phone) : [];
}

// a sale's: any party it can be made to (customers, suppliers, Others, agents, employees) with that phone, once all
// 10 digits are in
export function useBuyerPhoneMatches(phone: string) {
  const ready = phone.length === 10;
  const found = usePickableLedgers({ purpose: "receipt", receiptKind: "customer", payee: "buyer", search: phone }, ready);
  return ready ? (found.ledgers ?? []).filter((l) => l.party?.phone === phone) : [];
}

// any party already added with a phone (once all 10 digits are in), whatever they are to us: an order's party (a
// customer may sell to us, a supplier buy from us). (The search of every individual's ledger is a loan's, which takes
// them all; only parties with this phone are kept)
export function useAnyPartyPhoneMatches(phone: string) {
  const ready = phone.length === 10;
  const found = usePickableLedgers({ purpose: "receipt", receiptKind: "loanTaken", search: phone }, ready);
  return ready ? (found.ledgers ?? []).filter((l) => l.party?.phone === phone) : [];
}

// parties with a name like the one typed (3 letters or more, asked once typing pauses): only a suggestion, as two
// people can share a name
export function useNameMatches(name: string, receiptKind: ReceiptKind) {
  const [asked, setAsked] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setAsked(name.trim()), 300);
    return () => clearTimeout(timer);
  }, [name]);
  const ready = asked.length >= 3;
  const found = usePickableLedgers({ purpose: "receipt", receiptKind, search: asked }, ready);
  return ready ? (found.ledgers ?? []).filter((l) => l.party) : [];
}

// a dropdown of parties already added, under the phone (who has that number) or the name (similar names, with a way
// to close it); picking one uses them
export function PhoneMatches({
  matches,
  onUse,
  title,
  onClose,
}: {
  matches: Pickable[];
  onUse: (ledger: Pickable) => void;
  title?: string;
  onClose?: () => void;
}) {
  const t = useTranslations("transactions.receipt.finder");
  if (matches.length === 0) return null;

  return (
    <div
      role="listbox"
      aria-label={title ?? t("matches", { count: matches.length })}
      className="on-ivory absolute inset-x-0 top-full z-30 mt-1 flex max-h-80 flex-col gap-1 overflow-y-auto rounded-control border border-chestnut/25 bg-ivory p-1.5 text-chestnut"
    >
      <span className="flex items-center gap-2 px-1.5 pb-1 pt-0.5 text-xs font-semibold">
        <span className="flex-1">{title ?? t("matches", { count: matches.length })}</span>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="min-h-8 rounded-control px-2 font-medium underline underline-offset-2"
          >
            {t("noneOfThese")}
          </button>
        )}
      </span>
      {matches.map((l) => (
        <button
          key={l.id}
          type="button"
          role="option"
          aria-selected={false}
          onClick={() => onUse(l)}
          className="flex rounded-control px-3 py-2.5 text-left hover:bg-chestnut/[0.06]"
        >
          <PartyPick ledger={l} party={l.party!} />
        </button>
      ))}
    </div>
  );
}
