"use client";

import {
  ArrowLeft,
  Ban,
  BookOpen,
  Calendar,
  CircleAlert,
  HandCoins,
  MapPin,
  Phone,
  Plus,
} from "lucide-react";
import Link from "~/components/ui/app-link";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { DateRangeFilter, inDays, type Range, rangeDays } from "~/components/ui/date-range-filter";
import { FilterPick, ListBar } from "~/components/ui/list-bar";
import { PageHead } from "~/components/ui/page-head";
import { HEAD_TAG, MAIN_ON_IVORY, PAGE, QUIET_ON_IVORY } from "~/components/ui/page-styles";
import { Spinner } from "~/components/ui/icons/spinner";
import { WhatsAppIcon } from "~/components/ui/icons/whatsapp-icon";
import { rupees } from "~/lib/format";
import { useLocalLetters } from "~/lib/use-local-letters";
import { cn } from "~/lib/utils";
import { usePartyDues } from "~/providers/dues";
import type { RouterOutputs } from "@repo/trpc/client";

import { indiaDay } from "../account/balance";
import { kindOf, PARTY_KINDS } from "../account/party/party-kinds";
import { TAB_ICON } from "./dues-board";
import { DueInsights, DUE_STATUSES, type DueStatus } from "./due-insights";
import type { DueKind } from "./due-kinds";
import { dayText, daysUntil, NEAR_DAYS } from "./due-parts";
import { FACE, TONE } from "./due-tile";

type Page = RouterOutputs["transactions"]["due"]["party"];
type Due = Page["dues"][number];

// a due's standing: overdue, almost due (within NEAR_DAYS), or not due (no due date counts as not due)
const statusOf = (d: Due): DueStatus =>
  d.overdue ? "overdue" : d.dueOn && daysUntil(d.dueOn) <= NEAR_DAYS ? "almost" : "notDue";

// the amount filter: what's left of a due, in four bands
type Band = "upTo10k" | "to1L" | "to5L" | "above5L";
const BANDS: Band[] = ["upTo10k", "to1L", "to5L", "above5L"];
const inBand = (left: number, b: Band) =>
  b === "upTo10k"
    ? left <= 10_000
    : b === "to1L"
      ? left > 10_000 && left <= 100_000
      : b === "to5L"
        ? left > 100_000 && left <= 500_000
        : left > 500_000;

// each kind's word beside the party's name: who they are to us
const TYPE_WORD: Record<DueKind, "debtor" | "creditor" | "borrower" | "lender"> = {
  debtor: "debtor",
  creditor: "creditor",
  loanGiven: "borrower",
  loanTaken: "lender",
};

// money owed to us (a debtor, a loan we gave): each due can be reminded on WhatsApp or booked as a bad debt; a receipt
// records it. Money we owe is recorded with a payment
const OWED_TO_US: DueKind[] = ["debtor", "loanGiven"];

// /dues/[kind]/[party], admin only: one party's dues of one kind. The head (as Stock's): the short name (or full name)
// with its type, the full name, phone and town under it; a pie of how much is overdue, almost due and not due; + Receipt
// (or + Payment) and Ledger on the right. Then the list bar (dues, due, overdue and days to settle; the due's standing,
// due date, transaction date, amount and a search), then its open dues, oldest first (the table)
export function PartyDues({ kind, partyId }: { kind: DueKind; partyId: string }) {
  const t = useTranslations("dues");
  const tp = useTranslations("dues.party");
  const tf = useTranslations("dues.filters");
  const local = useLocalLetters();
  const read = usePartyDues({ kind, partyId });
  const BackIcon = TAB_ICON[kind];

  // the list bar's filters and search
  const [status, setStatus] = useState<DueStatus | null>(null);
  const [dueRange, setDueRange] = useState<Range | null>(null);
  const [duePicked, setDuePicked] = useState({ from: "", to: "" });
  const [txnRange, setTxnRange] = useState<Range | null>(null);
  const [txnPicked, setTxnPicked] = useState({ from: "", to: "" });
  const [band, setBand] = useState<Band | null>(null);
  const [search, setSearch] = useState("");

  const back = (
    <Link
      href={`/dues/${kind}`}
      className="inline-flex min-h-11 w-fit items-center gap-2 text-sm text-ivory/80 hover:text-ivory"
    >
      <ArrowLeft className="size-4" aria-hidden /> <BackIcon className="size-4" aria-hidden />{" "}
      {t(`tabs.${kind}`)}
    </Link>
  );

  if (!read.page)
    return (
      <main className={`${PAGE} pb-16`}>
        {back}
        {read.loading ? (
          <p className="mt-16 flex items-center justify-center gap-2 text-ivory/70">
            <Spinner /> {t("loading")}
          </p>
        ) : (
          <p role="alert" className="mt-16 flex items-center justify-center gap-2">
            <CircleAlert className="size-4" aria-hidden /> {tp("loadError")}
          </p>
        )}
      </main>
    );

  const d = read.page;
  const name = local(d.party.name);
  const owedToUs = OWED_TO_US.includes(kind);
  const ledger = `${PARTY_KINDS[kindOf(d.party.types)].path}/${d.party.id}`;

  // how much is overdue, almost due and not due, for the pie
  const amounts = Object.fromEntries(
    DUE_STATUSES.map((s) => [
      s,
      d.dues
        .filter((x) => statusOf(x) === s)
        .reduce((sum, x) => sum + Math.round(x.left * 100), 0) / 100,
    ]),
  ) as Record<DueStatus, number>;

  // the dues shown: by standing, due date, transaction date, amount and the search (transaction ID or amount)
  const dueDays = rangeDays(dueRange, duePicked);
  const txnDays = rangeDays(txnRange, txnPicked);
  const query = search.trim().toLowerCase();
  const shown = d.dues
    .filter((x) => status === null || statusOf(x) === status)
    .filter((x) => dueRange === null || (x.dueOn !== null && inDays(x.dueOn, dueDays)))
    .filter((x) => txnRange === null || inDays(indiaDay(x.dated), txnDays))
    .filter((x) => band === null || inBand(x.left, band))
    .filter(
      (x) =>
        query === "" ||
        [x.assignedId, String(x.amount), String(x.left)].some((v) =>
          v.toLowerCase().includes(query),
        ),
    )
    .sort((a, b) => new Date(a.dated).getTime() - new Date(b.dated).getTime());

  return (
    <main className={`${PAGE} flex flex-col gap-3 pb-16`}>
      {back}

      {/* the head on an ivory card, as Stock's: the name with its type, the details under it, the pie on the left and
          the buttons on the right */}
      <PageHead
        name={d.party.shortName ?? name}
        tags={<span className={HEAD_TAG}>{tp(`types.${TYPE_WORD[kind]}`)}</span>}
        details={
          (d.party.shortName || d.party.phone || d.party.city) && (
            <div className="-mt-2 flex flex-col gap-1">
              {d.party.shortName && <p className="truncate text-base font-semibold">{name}</p>}
              {(d.party.phone || d.party.city) && (
                <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm opacity-75">
                  {d.party.phone && (
                    <span className="tabular inline-flex items-center gap-1.5 whitespace-nowrap">
                      <Phone className="size-3.5" aria-hidden /> +91 {d.party.phone}
                    </span>
                  )}
                  {d.party.city && (
                    <span className="inline-flex items-center gap-1.5 leading-normal">
                      <MapPin className="size-3.5" aria-hidden /> {local(d.party.city)}
                    </span>
                  )}
                </p>
              )}
            </div>
          )
        }
        insights={
          <DueInsights counts={amounts} loading={false} totalLabel={t("totalDue")} prefix="₹" />
        }
        actions={
          <>
            <Link
              href={owedToUs ? "/transaction/receipt" : "/transaction/payment"}
              className={MAIN_ON_IVORY}
            >
              <Plus className="size-5" aria-hidden /> {tp(owedToUs ? "addReceipt" : "addPayment")}
            </Link>
            {!d.dues[0]?.lenderId && (
              <Link href={ledger} className={QUIET_ON_IVORY}>
                <BookOpen className="size-4" aria-hidden /> {tp("ledger")}
              </Link>
            )}
            {/* a bad debt is an Others entry, opened with Bad debts and this party picked (their dues written off
                oldest first); only for money owed to us */}
            {owedToUs && (
              <Link
                href={`/transaction/other?debit=badDebts&party=${d.party.id}`}
                className={cn(QUIET_ON_IVORY, "border-danger text-danger")}
              >
                <Ban className="size-4" aria-hidden /> {tp("recordBadDebt")}
              </Link>
            )}
            
          </>
        }
      />

      {/* the filters (standing, due date, transaction date, amount) and the search, then the figures */}
      <ListBar
        stats={[
          { value: d.dues.length, label: tp("tiles.dues") },
          { value: Math.round(d.left), label: tp("tiles.total"), prefix: "₹" },
          { value: Math.round(d.overdue), label: tp("tiles.overdue"), prefix: "₹" },
          ...(d.averageDays === null ? [] : [{ value: d.averageDays, label: tp("tiles.average") }]),
        ]}
        filters={
          <>
            <FilterPick
              label={tf("due")}
              allLabel={tf("allDue")}
              value={status}
              options={DUE_STATUSES.map((s) => ({ key: s, label: tf(s) }))}
              onPick={setStatus}
            />
            <DateRangeFilter
              label={tp("dueDate")}
              allLabel={tp("allDueDates")}
              range={dueRange}
              onRange={setDueRange}
              picked={duePicked}
              onPicked={setDuePicked}
            />
            <DateRangeFilter
              label={tp("txnDate")}
              allLabel={tp("allTxnDates")}
              range={txnRange}
              onRange={setTxnRange}
              picked={txnPicked}
              onPicked={setTxnPicked}
            />
            <FilterPick
              label={tp("amount")}
              allLabel={tp("allAmounts")}
              value={band}
              options={BANDS.map((b) => ({ key: b, label: tp(`bands.${b}`) }))}
              onPick={setBand}
            />
          </>
        }
        search={{ label: tp("search"), value: search, onChange: setSearch, maxLength: 30 }}
      />

      {/* the open dues, oldest first */}
      {d.dues.length === 0 ? (
        <p className="on-ivory rounded-2xl bg-ivory p-5 text-center text-sm text-chestnut/70">
          {tp("noDues")}
        </p>
      ) : shown.length === 0 ? (
        <p className="mt-10 text-center text-ivory/70">{tf("noMatch")}</p>
      ) : (
        <DuesTable page={d} shown={shown} partyName={name} owedToUs={owedToUs} />
      )}
    </main>
  );
}

// the open dues, one table at every width: its standing as a face, the due date over the transaction ID (opening it in
// History), what's left, and when it's overdue its action: Remind on WhatsApp (owed to us) or Pay (we owe)
function DuesTable({
  page,
  shown,
  partyName,
  owedToUs,
}: {
  page: Page;
  shown: Due[];
  partyName: string;
  owedToUs: boolean;
}) {
  const tp = useTranslations("dues.party");
  const tf = useTranslations("dues.filters");

  // a reminder about one due: WhatsApp on the party's chat (or a contact to pick, with no phone) with the message ready
  const reminder = (x: Due) => {
    const values = {
      name: partyName,
      left: rupees(x.left),
      id: x.assignedId,
      dated: dayText(new Date(x.dated)),
    };
    const text = !x.dueOn
      ? tp("rowReminderOpen", values)
      : x.overdue
        ? tp("rowReminderLate", { ...values, on: dayText(x.dueOn) })
        : tp("rowReminder", { ...values, by: dayText(x.dueOn) });
    const p = page.party;
    const to = p.phone
      ? `${(p.countryCode ?? "+91").replace(/\D/g, "")}${p.phone.replace(/\D/g, "").slice(-10)}`
      : "";
    return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
  };

  // the action's look: the tile's Send reminder
  const act =
    "inline-flex min-h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-control bg-chestnut px-2.5 text-xs font-semibold text-ivory";
  const cell = "px-2 py-3 first:pl-3 last:pr-3 sm:px-4";

  return (
    <div className="on-ivory overflow-x-auto rounded-control bg-ivory text-chestnut">
      <table className="w-full text-sm">
        {/* Transaction ID, Due date, Due, Status, Action */}
        <thead>
          <tr className="text-left text-[0.68rem] uppercase tracking-[0.08em] text-chestnut/60">
            <th className={cn(cell, "py-2.5 font-semibold")}></th>
            <th className={cn(cell, "py-2.5 font-semibold")}>{tp("cols.txn")}</th>
            <th className={cn(cell, "py-2.5 text-right font-semibold")}>{tp("cols.due")}</th>
            <th className={cn(cell, "py-2.5 text-right font-semibold")}>{tp("cols.action")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-chestnut/10 border-t border-chestnut/10">
          {shown.map((x) => {
            const status = statusOf(x);
            const Face = FACE[status];
            return (
              <tr key={x.id} className={cn(x.overdue && "bg-danger/[0.04]")}>
                {/* the face, its word beside it from a tablet up */}
                <td className={cell}>
                  <span
                    title={tf(status)}
                    className={cn(
                      "inline-flex flex-col items-center gap-2 text-xs font-semibold",
                      TONE[status],
                    )}
                  >
                    <Face className="size-5" strokeWidth={2.5} aria-hidden />
                    <span className="max-sm:sr-only">{tf(status)}</span>
                  </span>
                </td>
                {/* the due date with its calendar on top, then the ID (opening the transaction in History) */}
                <td className={cn(cell, "flex flex-col gap-1")}>
                  <span className="tabular flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-chestnut/60">
                    <Calendar className="size-3.5" aria-hidden />
                    {x.dueOn ? dayText(x.dueOn) : tp("noDueDate")}
                  </span>
                  <Link
                    href={`/history?txn=${x.transactionId}`}
                    className="tabular mt-1 inline-block whitespace-nowrap font-semibold underline decoration-chestnut/30 underline-offset-4 hover:decoration-chestnut"
                  >
                    {x.assignedId}
                  </Link>
                </td>
                <td
                  className={cn(
                    cell,
                    `tabular whitespace-nowrap text-right font-heading text-base font-bold ${status === "overdue" ? "text-danger" : "text-base"}`,
                  )}
                >
                  {rupees(x.left)}
                </td>
                {/* once overdue: Remind (owed to us) or Pay (we owe) */}
                <td className={cn(cell, "text-right")}>
                  {x.overdue &&
                    (owedToUs ? (
                      <a href={reminder(x)} target="_blank" rel="noreferrer" className={act}>
                        <WhatsAppIcon className="size-3.5" /> {tp("remind")}
                      </a>
                    ) : (
                      <Link href="/transaction/payment" className={act}>
                        <HandCoins className="size-3.5" aria-hidden /> {tp("pay")}
                      </Link>
                    ))}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
