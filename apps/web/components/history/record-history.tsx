"use client";

import Link from "~/components/ui/app-link";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { CopyButton } from "~/components/ui/copy-button";
import { PageHead } from "~/components/ui/page-head";
import { PieLegend } from "~/components/ui/pie-legend";
import { TimelineRow } from "~/components/ui/timeline";
import { useBankName } from "~/lib/bank-names";
import { rupees, titleCase } from "~/lib/format";
import type { HistoryTransaction } from "~/providers/history";

import { ChangeList, type ChangeRow, type ItemChanges, namesOf, withGst } from "./change-list";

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
type LoggedBank = {
  bankDetailsId: string;
  name: string;
  last4: string;
  amount: number;
  referenceNumber: string | null;
};

// what a sale's or purchase's edit changed, as an order's reads: each product's quantity and price with GST (an item added
// goes from 0, one removed to 0), then the rest in the form's order. The total is left out: the changes say it. Money
// moved with the edit (received, paid, refunded): the amount alone
function useTradeChanges(
  kind: "sale" | "purchase",
  items: HistoryTransaction["editItems"],
  gstOf: (productId: string) => number | null,
) {
  const t = useTranslations("history.timeline.fields");
  const tl = useTranslations("history.editLog");
  const to = useTranslations("orders.editLog");
  const bankName = useBankName();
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
  // (no amount: ₹0, never a dash, which reads as minus)
  const money = (v: unknown) => rupees(typeof v === "number" ? v : 0);
  const plain = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v : "—");
  const charges =
    kind === "sale"
      ? (["transport", "packing", "loading"] as const)
      : (["freight", "packing", "loading", "other"] as const);
  return (changes: Change[]): { items: ItemChanges[]; others: ChangeRow[] } => {
    const c = (field: string) => changes.find((x) => x.field === field);
    const rows: ChangeRow[] = [];
    const add = (field: string, label: string, show: (v: unknown) => string) => {
      const x = c(field);
      if (x) rows.push({ key: field, label, old: show(x.old), now: show(x.new) });
    };
    add("date", t("date"), day);
    add("customer", t("customer"), (v) => (typeof v === "string" && v ? titleCase(v) : "—"));
    add("supplier", t("supplier"), (v) => (typeof v === "string" && v ? titleCase(v) : "—"));
    add("phone", t("phone"), plain);
    add("email", t("email"), plain);
    add("kind", t("kind"), (v) => (v === "cash" || v === "credit" ? t(v) : "—"));
    add("creditPeriodDays", t("creditPeriod"), (v) =>
      typeof v === "number" ? t("days", { n: v }) : t("noPeriod"),
    );
    // each product changed: what it was and is (an old log kept no rate before: its rate isn't compared). Its GST %: the
    // bill's own, or (off the bill since) the product's
    const changed: ItemChanges[] = [];
    const logged = c("items");
    if (logged && Array.isArray(logged.old) && Array.isArray(logged.new)) {
      const was = logged.old as LoggedItem[];
      const is = logged.new as LoggedItem[];
      for (const id of new Set([...was, ...is].map((i) => i.productId))) {
        const before = was.find((i) => i.productId === id);
        const now = is.find((i) => i.productId === id);
        const item = items.find((i) => i.productId === id);
        const gst = gstOf(id) ?? item?.gstRate ?? null;
        const price = (rate: number) => rupees(gst === null ? rate : withGst(rate, gst));
        const own: ChangeRow[] = [];
        if (before?.quantity !== now?.quantity)
          own.push({
            key: "quantity",
            label: to("quantity"),
            old: (before?.quantity ?? 0).toLocaleString("en-IN"),
            now: (now?.quantity ?? 0).toLocaleString("en-IN"),
          });
        if (before?.rate !== undefined && now?.rate !== undefined && before.rate !== now.rate)
          own.push({
            key: "rate",
            label: to(gst === null ? "rate" : kind === "sale" ? "priceGst" : "purchasePriceGst"),
            old: price(before.rate),
            now: price(now.rate),
          });
        if (own.length > 0)
          changed.push({
            key: id,
            ...(item ? namesOf(item) : { top: null, name: "—" }),
            rows: own,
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
            key: `charge-${name}`,
            label: t(name),
            old: rupees(a),
            now: rupees(b),
          });
      });
    add("billTo", t("billTo"), plain);
    add("billFrom", t("billFrom"), plain);
    add("gstin", t("gstin"), plain);
    add("shipTo", t("shipTo"), plain);
    add("vehicleNumber", t("vehicle"), plain);
    add("remarks", t("remarks"), plain);
    // money that moved with the edit
    for (const field of ["received", "tds", "refunded", "paid", "takenBack"] as const) {
      const x = c(field);
      if (x && typeof x.new === "number")
        rows.push({ key: field, label: t(field), now: rupees(x.new) });
    }
    // what of it went through each bank account, with that transfer's reference number
    const banks = c("banks");
    if (banks && Array.isArray(banks.new))
      for (const b of banks.new as LoggedBank[]) {
        const account = `${bankName(b.name)} •••• ${b.last4}`;
        rows.push({ key: b.bankDetailsId, label: account, now: rupees(b.amount) });
        if (b.referenceNumber)
          rows.push({
            key: `${b.bankDetailsId}-ref`,
            label: tl("bankReference", { account }),
            now: b.referenceNumber,
          });
      }
    return { items: changed, others: rows };
  };
}

// a sale's or purchase's History, under its document (not printed), as an order's (as narrow as its column there): its edits and returns newest first,
// each one word (Edited, Returned, Return cancelled) with who did it under it and its day and time on the right, what
// it changed or its return's details folded under it; last, Sold or Purchased, by whom and when
export function RecordHistory({
  kind,
  record,
  gstOf,
}: {
  kind: "sale" | "purchase";
  record: HistoryTransaction;
  // an item's GST % on the bill (none: it isn't on it any more)
  gstOf: (productId: string) => number | null;
}) {
  const t = useTranslations("history.timeline");
  const th = useTranslations("history");
  const locale = useLocale();
  const changesOf = useTradeChanges(kind, record.editItems, gstOf);
  const events = [
    // each edit with what it changed; one that changed nothing shown is left out
    ...record.edits.flatMap((e, i) => {
      const changes = changesOf(e.changes);
      return changes.items.length + changes.others.length === 0
        ? []
        : [
            {
              key: `edit-${i}`,
              at: new Date(e.at),
              title: th("edited"),
              by: e.byName,
              details: <ChangeList items={changes.items} others={changes.others} />,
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
