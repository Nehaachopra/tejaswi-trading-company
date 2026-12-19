"use client";

import { ArrowLeft, ArrowRight, ChevronDown, CircleAlert } from "lucide-react";
import { useTranslations } from "next-intl";

import { FieldMessage } from "~/components/ui/field-message";
import { PAGE } from "~/components/ui/page-styles";
import { Spinner } from "~/components/ui/icons/spinner";
import { rupees } from "~/lib/format";
import { cn } from "~/lib/utils";

import { money, type SummaryLine } from "./form-basics";

// the frame the receipt and payment forms share: the page while it loads or can't, the card on its own with Back,
// its name and Next, and the summary beside it (wide screens) or folded into a bar above it (phones)

// a line of the summary: which card it goes back to, its heading, and what was answered
export type SummaryItem<S extends string> = {
  key: string;
  step: S;
  heading: string;
  value: SummaryLine | SummaryLine[] | null;
};

// the page with only a note in it: still loading, or what couldn't be had with Try again
export function EntryNote({
  title,
  loading,
  failed,
  onRetry,
  children,
}: {
  title: string;
  loading?: boolean;
  failed?: boolean;
  onRetry?: () => void;
  children: React.ReactNode;
}) {
  const t = useTranslations("transactions.payment.form");
  return (
    <main className={`${PAGE} pb-28`}>
      <h1 className="sr-only">{title}</h1>
      {loading ? (
        <p className="mt-16 flex items-center justify-center gap-2 text-ivory/70">
          <Spinner /> {children}
        </p>
      ) : (
        <div
          role={failed ? "alert" : undefined}
          className="on-ivory flex flex-col gap-4 rounded-2xl bg-ivory p-5 text-chestnut sm:flex-row sm:items-center sm:justify-between"
        >
          <p className="flex items-center gap-2">
            <CircleAlert className="size-5 shrink-0" aria-hidden /> {children}
          </p>
          {failed && onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="flex min-h-11 w-full items-center justify-center rounded-control bg-chestnut px-5 font-semibold text-ivory sm:w-auto"
            >
              {t("tryAgain")}
            </button>
          )}
        </div>
      )}
    </main>
  );
}

// the form's page: the card on the left (the summary bar above it on a phone, once there's something in it) and the
// summary on the right on a wide screen
export function EntryPage({
  title,
  summaryLabel,
  showBar,
  bar,
  summary,
  children,
}: {
  title: string;
  summaryLabel: string;
  showBar: boolean;
  bar: React.ReactNode;
  summary: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <main className="mx-auto flex w-full max-w-6xl items-start gap-6 px-4 pb-28 pt-6 sm:px-6 lg:pb-10">
      <h1 className="sr-only">{title}</h1>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        {showBar && <div className="lg:hidden">{bar}</div>}
        {children}
      </div>
      <aside aria-label={summaryLabel} className="sticky top-20 hidden w-80 shrink-0 lg:block">
        {summary}
      </aside>
    </main>
  );
}

// the stage's end, in view on every stage: at the screen's bottom, on a phone above the bottom bar (and its raised +);
// across the card's full width, under a line. Next, Save or a stage's own button (the products stage's Cart) sit in it
export const STICKY_FOOT =
  "sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-col gap-2 rounded-b-2xl border-t border-chestnut/30 bg-ivory px-4 pb-4 pt-2.5 max-lg:bottom-[calc(4rem+1px+env(safe-area-inset-bottom))] max-lg:pb-6 sm:-mx-5 sm:-mb-5 sm:px-5";

// one card: Back to the card before, its name (Change beside it for someone new), what it holds, then Next (or the
// card's own end, as Save on the last), and under it what it still needs once Next or Save was tapped. Keyed by the
// caller with its id, so each card comes in fresh
export function StepCard({
  id,
  name,
  onBack,
  backDisabled = false,
  onChange,
  missing,
  end,
  hideName = false,
  sideName,
  noLine = false,
  children,
}: {
  // Back can't be tapped while the save is going through (it would leave the card mid-save)
  backDisabled?: boolean;
  id: string;
  name: string;
  // the name for screen readers only (a salary's Amount card, whose meter says what it's about)
  hideName?: boolean;
  // a second part's heading, level with the name where the card's right half starts (a sale's Source beside its
  // Payment); wider screens only, a phone shows it over the part itself
  sideName?: string | null;
  // the foot without its line above (a sale's and a purchase's Details, their edits' and returns')
  noLine?: boolean;
  onBack: (() => void) | null;
  onChange: (() => void) | null;
  missing: string | null;
  // Next, the save, or nothing (a card that moves on by itself)
  end: React.ReactNode;
  children: React.ReactNode;
}) {
  const tr = useTranslations("transactions.receipt");
  const tpick = useTranslations("transactions.picker");
  return (
    <section
      aria-labelledby={`card-${id}`}
      // (a field the cursor is put on stops above the sticky foot, never behind it)
      className="txn-card on-ivory chat-rise flex flex-col gap-4 rounded-2xl bg-ivory p-4 text-chestnut sm:p-5 [&_*]:scroll-mb-40"
    >
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          disabled={backDisabled}
          className="-mb-1 flex min-h-9 w-fit items-center gap-1.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ArrowLeft className="size-4" aria-hidden /> {tr("back")}
        </button>
      )}
      <div className={cn("-mb-1 flex items-center", sideName ? "gap-0" : "justify-between gap-2")}>
        <h2
          id={`card-${id}`}
          className={cn(
            "text-xs font-semibold uppercase tracking-[0.08em] opacity-60",
            hideName && "sr-only",
            sideName && "sm:w-[calc(50%+1.5rem)] sm:shrink-0",
          )}
        >
          {name}
        </h2>
        {sideName && (
          <span aria-hidden className="hidden text-xs font-semibold uppercase tracking-[0.08em] opacity-60 sm:block">
            {sideName}
          </span>
        )}
        {onChange && (
          <button
            type="button"
            onClick={onChange}
            className="text-sm font-semibold underline underline-offset-2"
          >
            {tpick("change")}
          </button>
        )}
      </div>
      {children}
      {/* Next or Save, and what's still missing just below it, in the sticky foot */}
      {(end || missing) && (
        <div className={cn(STICKY_FOOT, noLine && "border-t-0")}>
          {end}
          {missing && <FieldMessage className="mt-0">{missing}</FieldMessage>}
        </div>
      )}
    </section>
  );
}

// Next: on to the card after this one (data-recheck: a tap brings back the problems' words that had gone)
// (`busy`: something is being read before it goes on)
export function NextButton({ onClick, busy = false }: { onClick: () => void; busy?: boolean }) {
  const tr = useTranslations("transactions.receipt");
  return (
    <button
      type="button"
      data-recheck
      onClick={onClick}
      className="mt-2 flex min-h-12 w-full items-center justify-center gap-2 rounded-control bg-chestnut font-heading text-lg font-bold text-ivory transition-colors hover:bg-chestnut/90"
    >
      {tr("next")} {busy ? <Spinner /> : <ArrowRight className="size-5" aria-hidden />}
    </button>
  );
}

// phones: the total, in a bar that opens to the summary's lines
export function SummaryBar({
  label,
  total,
  open,
  onToggle,
  children,
}: {
  label: string;
  // none: only the lines (an order with an item not priced)
  total: number | null;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  // a ticket out of its slot: closed, one row (Summary, the total, ⌄); open, the lines under it
  return (
    <div>
      <div className="ticket-slot" aria-hidden />
      <div className="ticket-paper on-ivory flow-root bg-ivory pt-1 text-chestnut">
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className="flex min-h-12 w-full items-center justify-between gap-3 px-4"
        >
          <span className="text-xs font-semibold uppercase tracking-[0.08em] opacity-60">
            {label}
          </span>
          <span className="flex items-center gap-3">
            {total !== null && <span className={cn(money, "text-lg")}>{rupees(total)}</span>}
            <ChevronDown
              className={cn("size-4 transition-transform", open && "rotate-180")}
              aria-hidden
            />
          </span>
        </button>
        {open && <div className="px-4 pb-3">{children}</div>}
      </div>
    </div>
  );
}

// wide screens: its name, what it comes to (its breakup is under the amount), then the lines
export function SummaryCard({
  label,
  total,
  children,
}: {
  label: string;
  // none: only the lines (an order with an item not priced)
  total: number | null;
  children: React.ReactNode;
}) {
  // a ticket out of its slot
  return (
    <div>
      <div className="ticket-slot" aria-hidden />
      <div className="ticket-paper on-ivory flex flex-col gap-3 bg-ivory p-4 pt-5 text-chestnut">
        <h2 className="-mb-1 text-xs font-semibold uppercase tracking-[0.08em] opacity-60">
          {label}
        </h2>
        {total !== null && <p className={cn(money, "text-3xl")}>{rupees(total)}</p>}
        {children}
      </div>
    </div>
  );
}

// a line for each card answered (one left empty has none); a line goes back to its card, up to the first one not yet
// filled in
export function SummaryLines<S extends string>({
  type,
  typeAction = null,
  items,
  current,
  reachable,
  onPick,
}: {
  // what kind of transaction it is ("Sale", "Purchase order"; a dispatch's links its order): the first line, Type over it (none: no Type line)
  type?: React.ReactNode;
  // a button at the right of the Type line (a dispatch's Edit order)
  typeAction?: React.ReactNode;
  items: SummaryItem<S>[];
  current: S;
  reachable: (s: S) => boolean;
  onPick: (s: S) => void;
}) {
  const t = useTranslations("transactions.payment.form");
  const lines = items.filter(
    (l) => l.value !== null && l.value !== "" && !(Array.isArray(l.value) && l.value.length === 0),
  );
  return (
    <dl className="flex flex-col border-t border-chestnut/15">
      {/* the transaction's type, first: Type, and under it what it is, as the other lines */}
      {type && (
        <div className="flex items-center gap-3 border-b border-chestnut/15 py-2">
          <div className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
            <dt className="text-[0.65rem] font-semibold uppercase tracking-[0.08em] opacity-60">
              {t("summaryType")}
            </dt>
            <dd className={cn("w-full font-semibold", typeAction ? "break-words" : "truncate")}>{type}</dd>
          </div>
          {typeAction}
        </div>
      )}
      {lines.map((l) => (
        <button
          key={l.key}
          type="button"
          disabled={!reachable(l.step)}
          onClick={() => onPick(l.step)}
          className={cn(
            "flex flex-col items-start gap-0.5 border-b border-chestnut/15 py-2 text-left hover:bg-chestnut/4",
            l.step === current && "font-bold",
          )}
        >
          <dt className="text-[0.65rem] font-semibold uppercase tracking-[0.08em] opacity-60">
            {l.heading}
          </dt>
          <dd className="flex w-full flex-col gap-1.5 font-semibold">
            {(Array.isArray(l.value) ? l.value : [l.value!]).map((line, i) =>
              typeof line === "string" ? (
                <span key={i} className="truncate">
                  {line}
                </span>
              ) : (
                <span key={i} className="flex items-center justify-between gap-3">
                  {/* a small square photo first, when the line has one (an order's item) */}
                  {line.image && <span className="shrink-0">{line.image}</span>}
                  {/* the place (cash, a bank account) smaller; its amount as it is */}
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    {/* over the name, small and muted, when the line has one (a sale order row's category) */}
                    {line.above && <span className="truncate text-xs font-normal opacity-70">{line.above}</span>}
                    <span className="flex min-w-0 items-baseline gap-1.5 text-sm">
                      <span className="min-w-0 truncate">{line.name}</span>
                      {/* beside the name, as strong (a sale order row's pack size) */}
                      {line.nameEnd && <span className="tabular ml-1.5 shrink-0">{line.nameEnd}</span>}
                      {/* right after the name, muted, when the line has one (a purchase item's ×quantity) */}
                      {line.middle && (
                        <span className="tabular shrink-0 font-normal opacity-60">{line.middle}</span>
                      )}
                    </span>
                  </span>
                  <span className="tabular shrink-0">{line.amount}</span>
                </span>
              ),
            )}
          </dd>
        </button>
      ))}
    </dl>
  );
}
