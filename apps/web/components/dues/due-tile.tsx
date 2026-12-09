"use client";

import { Calendar, ChevronRight, Frown, HandCoins, MapPin, Meh, Phone, Smile } from "lucide-react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";

import { WhatsAppIcon } from "~/components/ui/icons/whatsapp-icon";
import { PENDING_TONE } from "~/components/ui/glow-dot";
import { dateThenDay, rupees } from "~/lib/format";
import { useLocalLetters } from "~/lib/use-local-letters";
import { cn } from "~/lib/utils";

import type { Party } from "./dues-board";
import type { DueStatus } from "./due-insights";
import type { DueKind } from "./due-kinds";
import { dayText } from "./due-parts";

// each standing's face and colour: a smile when not due, flat when almost due, sad when overdue (a party's dues table
// borrows them)
export const FACE = { notDue: Smile, almost: Meh, overdue: Frown } as const;
export const TONE: Record<DueStatus, string> = {
  notDue: "text-success",
  almost: PENDING_TONE,
  overdue: "text-danger",
};

// the action's look: the orders tile's Record dispatch
const ACTION =
  "relative z-10 flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-control bg-chestnut px-3 text-xs font-semibold text-ivory";

// one party on /dues, as an order's tile: the earliest open due date and its standing with its face; then the party
// (the link that opens its dues page, stretched over the tile), phone and town; then Total due, Repay due (we owe) or
// Send reminder (owed to us, on WhatsApp, once overdue or almost due) and the arrow
export function DueTile({
  kind,
  party: p,
  status,
}: {
  kind: DueKind;
  party: Party;
  status: DueStatus;
}) {
  const t = useTranslations("dues");
  const tf = useTranslations("dues.filters");
  const tp = useTranslations("dues.party");
  const locale = useLocale();
  const local = useLocalLetters();
  const Face = FACE[status];
  const weOwe = kind === "creditor" || kind === "loanTaken";

  // a reminder of everything due: WhatsApp on the party's chat (or a contact to pick, with no phone), the message ready
  const reminder = () => {
    const values = { name: p.partyName, left: rupees(p.left) };
    const text =
      p.overdue > 0
        ? tp("partyReminderLate", { ...values, overdue: rupees(p.overdue) })
        : p.nextDueOn
          ? tp("partyReminder", { ...values, by: dayText(p.nextDueOn) })
          : tp("partyReminderOpen", values);
    const to = p.partyPhone ? `91${p.partyPhone.replace(/\D/g, "").slice(-10)}` : "";
    return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
  };

  return (
    // the whole tile opens the party's dues (its link stretched over it); the action sits above that
    <li className="on-ivory relative flex flex-col gap-2.5 rounded-control bg-ivory p-3.5 text-chestnut">
      {/* the earliest open due date, then the standing with its face */}
      <span className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1 text-xs font-semibold text-chestnut/60">
          <Calendar className="size-3.5" aria-hidden />
          {p.nextDueOn ? dateThenDay(p.nextDueOn, locale) : tp("noDueDate")}
        </span>
        <span
          className={cn("flex shrink-0 items-center gap-1.5 text-xs font-semibold", TONE[status])}
        >
          {/* the face filled in its standing's colour, its eyes and mouth in ivory */}
          <Face className="size-5" fill="currentColor" stroke="var(--color-ivory)" strokeWidth={2} aria-hidden />
          {tf(status)}
        </span>
      </span>

      {/* the party: its short name first when it has one (the link that opens its dues page), the full name under it,
          then the phone and town */}
      <span className="my-2 flex min-w-0 flex-col gap-0.5">
        <Link
          href={`/dues/${kind}/${p.partyId}`}
          className="truncate text-base font-bold after:absolute after:inset-0 after:rounded-control"
        >
          {p.shortName ?? local(p.partyName)}
        </Link>
        {p.shortName && <span className="truncate text-sm">{local(p.partyName)}</span>}
        {(p.partyPhone || p.city) && (
          <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs opacity-70">
            {p.partyPhone && (
              <span className="tabular inline-flex items-center gap-1 whitespace-nowrap">
                <Phone className="size-3" aria-hidden /> +91 {p.partyPhone}
              </span>
            )}
            {p.city && (
              <span className="inline-flex min-w-0 items-center gap-1">
                <MapPin className="size-3 shrink-0" aria-hidden />{" "}
                <span className="truncate leading-normal">{local(p.city)}</span>
              </span>
            )}
          </span>
        )}
      </span>

      {/* Total due; at the right end Repay due or Send reminder, then the arrow */}
      <span className="flex min-h-9 items-center justify-between gap-3 border-t border-chestnut/15 pt-2.5 text-sm">
        <span className="flex items-baseline gap-2">
          <span className="opacity-70">{t("totalDue")}</span>
          <span className="tabular font-semibold">{rupees(p.left)}</span>
        </span>
        <span className="flex items-center gap-2">
          {weOwe ? (
            <Link href="/transaction/payment" className={ACTION}>
              <HandCoins className="size-3.5 shrink-0" aria-hidden />
              {t("repayDue")}
            </Link>
          ) : (
            // a reminder only once it's overdue or almost due
            status !== "notDue" && (
              <a href={reminder()} target="_blank" rel="noreferrer" className={ACTION}>
                <WhatsAppIcon className="size-3.5 shrink-0" />
                {t("sendReminder")}
              </a>
            )
          )}
          <ChevronRight className="size-5 shrink-0 opacity-60" aria-hidden />
        </span>
      </span>
    </li>
  );
}
