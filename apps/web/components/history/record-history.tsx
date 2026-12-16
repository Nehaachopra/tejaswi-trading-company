"use client";

import Link from "~/components/ui/app-link";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { CopyButton } from "~/components/ui/copy-button";
import { PageHead } from "~/components/ui/page-head";
import { PieLegend } from "~/components/ui/pie-legend";
import { TimelineRow } from "~/components/ui/timeline";
import { rupees, titleCase } from "~/lib/format";
import type { HistoryTransaction } from "~/providers/history";

import { ChangeRows, type Row } from "./edit-log";

// a sale's or purchase's head in History, under the back link: the insights (its packs returned and the rest, as a pie)
// on the left, its buttons on the right
export function RecordHead({
  record,
  packs,
  actions,
}: {
  record: HistoryTransaction;
  packs: number;
  actions: ReactNode;
}) {
  const t = useTranslations("history.timeline");
  const returned = Math.min(
    packs,
    record.returnedLines.reduce((a, l) => a + l.quantity, 0),
  );
  return (
    <PageHead
      insights={
        <PieLegend
          parts={[
            { key: "a-returned", name: t("returnedPacks"), quantity: returned },
            { key: "b-rest", name: t("notReturned"), quantity: packs - returned },
          ]}
          loading={false}
          emptyText={t("nothing")}
          otherLabel=""
          totalLabel={t("packsTotal")}
          keepEmpty
        />
      }
      actions={actions}
    />
  );
}

// one row's details, folded under its word: label on the left, value on the right
function Details({ rows }: { rows: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="tabular mt-1.5 flex flex-col border-t border-chestnut/15 text-sm">
      {rows.map((r) => (
        <div key={r.label} className="flex items-baseline justify-between gap-3 py-2">
          <dt className="min-w-0 opacity-70">{r.label}</dt>
          <dd className="flex min-w-0 items-center justify-end gap-1.5 text-right">{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

// a transaction's ID, opening it in History, with its copy button
function IdLink({ id, assignedId }: { id: string; assignedId: string }) {
  return (
    <>
      <Link href={`/history/${id}`} className="font-semibold underline underline-offset-2">
        {assignedId}
      </Link>
      <CopyButton value={assignedId} />
    </>
  );
}

type Change = HistoryTransaction["edits"][number]["changes"][number];
type LoggedItem = { productId: string; quantity: number; rate?: number };

// what a sale's or purchase's edit changed, as rows: each change its name, the old one struck off and the new beside
// it, in the form's order. Its items: each one's rate and quantity where they changed (an old log kept no rate before:
// its rate isn't compared). Money moved with the edit (received, paid, refunded): the amount alone
function useTradeRows(kind: "sale" | "purchase", nameOf: (productId: string) => string) {
  const t = useTranslations("history.timeline.fields");
  const locale = useLocale();
  const day = (v: unknown) =>
    typeof v === "string"
      ? new Date(`${v}T12:00:00+05:30`).toLocaleDateString(`${locale}-IN`, {
          day: "numeric",
          month: "short",
          year: "numeric",
          timeZone: "Asia/Kolkata",
        })
      : "—";
  const money = (v: unknown) => (typeof v === "number" ? rupees(v) : "—");
  const plain = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v : "—");
  const charges =
    kind === "sale"
      ? (["transport", "packing", "loading"] as const)
      : (["freight", "packing", "loading", "other"] as const);
  return (changes: Change[], key: string): Row[] => {
    const c = (field: string) => changes.find((x) => x.field === field);
    const rows: Row[] = [];
    const add = (field: string, label: string, show: (v: unknown) => string) => {
      const x = c(field);
      if (x) rows.push({ key: `${key}-${field}`, label, old: show(x.old), now: show(x.new) });
    };
    add("date", t("date"), day);
    add("billNumber", t("billNumber"), plain);
    add("customer", t("customer"), (v) => (typeof v === "string" && v ? titleCase(v) : "—"));
    add("kind", t("kind"), (v) => (v === "cash" || v === "credit" ? t(v) : "—"));
    add("creditPeriodDays", t("creditPeriod"), (v) =>
      typeof v === "number" ? t("days", { n: v }) : t("noPeriod"),
    );
    // each item's rate and quantity
    const items = c("items");
    if (items && Array.isArray(items.old) && Array.isArray(items.new)) {
      const was = items.old as LoggedItem[];
      for (const now of items.new as LoggedItem[]) {
        const before = was.find((w) => w.productId === now.productId);
        const name = nameOf(now.productId);
        if (before?.rate !== undefined && before.rate !== now.rate)
          rows.push({
            key: `${key}-rate-${now.productId}`,
            label: t("rate", { name }),
            old: rupees(before.rate),
            now: rupees(now.rate ?? 0),
          });
        if (before && before.quantity !== now.quantity)
          rows.push({
            key: `${key}-qty-${now.productId}`,
            label: t("quantity", { name }),
            old: String(before.quantity),
            now: String(now.quantity),
          });
      }
    }
    add("discount", t("discount"), money);
    // each charge that changed, in the form's order
    const ch = c("charges");
    if (ch && Array.isArray(ch.old) && Array.isArray(ch.new))
      charges.forEach((name, i) => {
        const a = Number((ch.old as unknown[])[i] ?? 0);
        const b = Number((ch.new as unknown[])[i] ?? 0);
        if (a !== b)
          rows.push({
            key: `${key}-charge-${name}`,
            label: t(name),
            old: rupees(a),
            now: rupees(b),
          });
      });
    add("total", t("total"), money);
    add("shipTo", t("shipTo"), plain);
    add("vehicleNumber", t("vehicle"), plain);
    add("bill", t("bill"), (v) => (typeof v === "string" && v ? t("attached") : "—"));
    add("remarks", t("remarks"), plain);
    // money that moved with the edit
    for (const field of ["received", "tds", "refunded", "paid", "takenBack"] as const) {
      const x = c(field);
      if (x && typeof x.new === "number")
        rows.push({ key: `${key}-${field}`, label: t(field), old: "", now: rupees(x.new) });
    }
    return rows;
  };
}

// a sale's or purchase's History, under its document (not printed), as an order's (as narrow as its column there): its edits and returns newest first,
// each one word (Edited, Returned, Return cancelled) with who did it under it and its day and time on the right, what
// it changed or its return's details folded under it; last, Sold or Purchased, by whom and when
export function RecordHistory({
  kind,
  record,
  nameOf,
}: {
  kind: "sale" | "purchase";
  record: HistoryTransaction;
  // an item's name, as its document shows it
  nameOf: (productId: string) => string;
}) {
  const t = useTranslations("history.timeline");
  const th = useTranslations("history");
  const locale = useLocale();
  const rowsOf = useTradeRows(kind, nameOf);
  const events = [
    // each edit with what it changed; one that changed nothing shown is left out
    ...record.edits.flatMap((e, i) => {
      const rows = rowsOf(e.changes, `edit-${i}`);
      return rows.length === 0
        ? []
        : [
            {
              key: `edit-${i}`,
              at: new Date(e.at),
              title: th("edited"),
              by: e.byName,
              details: (
                <div className="mt-1.5 border-t border-chestnut/15 pt-2">
                  <ChangeRows rows={rows} detailed={false} stackOnPhone />
                </div>
              ),
            },
          ];
    }),
    // each return with its transaction ID
    ...record.returns.map((r) => ({
      key: r.transactionId,
      at: new Date(r.at),
      title: t(r.status === "cancelled" ? "returnCancelled" : "returned"),
      by: r.byName,
      details: (
        <Details
          rows={[
            {
              label: t("transactionId"),
              value: <IdLink id={r.transactionId} assignedId={r.assignedId} />,
            },
          ]}
        />
      ),
    })),
  ].sort((x, y) => y.at.getTime() - x.at.getTime());

  return (
    <section className="no-print on-ivory mt-6 flex w-full min-w-0 max-w-md flex-col gap-3 rounded-control bg-ivory p-4 text-chestnut">
      <h2 className="text-xs font-semibold uppercase tracking-[0.08em] opacity-60">
        {th("title")}
      </h2>
      <ol className="flex flex-col">
        {events.map((e) => (
          <TimelineRow
            key={e.key}
            at={e.at}
            title={e.title}
            by={e.by}
            facts={[]}
            details={e.details}
            locale={locale}
          />
        ))}
        <TimelineRow
          at={new Date(record.createdAt)}
          title={t(kind === "sale" ? "sold" : "purchased")}
          by={record.createdByName}
          facts={[]}
          locale={locale}
          last
        />
      </ol>
    </section>
  );
}
