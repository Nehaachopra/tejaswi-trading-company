"use client";

import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { ByWhen } from "~/components/ui/by-when";
import { rupees, titleCase } from "~/lib/format";

import type { OrderDoc } from "../transaction/order/doc-data";

type Edit = OrderDoc["order"]["edits"][number];
type Change = Edit["changes"][number];

// an item as the order's document names it: "Category | Sub-category" on a small line (when known), then its name
export type Particulars = { top: string | null; name: string };

// the order's edits as a card like History's, newest first (not printed): by whom and when; each item changed with its
// particulars on the left and on the right what changed, the old struck off and the new beside it (a quantity as a
// number, a rate in rupees; an item added from 0, removed to 0); then who it's with, the expected day, the discount and
// remarks, label left
export function OrderEditLog({
  edits,
  particulars,
  sale,
  className,
}: {
  edits: Edit[];
  particulars: (c: Change) => Particulars;
  sale: boolean;
  className: string;
}) {
  const t = useTranslations("orders.editLog");
  const th = useTranslations("history.editLog");
  const locale = useLocale();
  if (edits.length === 0) return null;

  const when = (at: Date | string) =>
    new Date(at).toLocaleString(`${locale}-IN`, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
  // a day in words, a sum in rupees, a count, anything empty as a dash
  const day = (v: string | null) =>
    v ? new Date(`${v}T12:00:00+05:30`).toLocaleDateString(`${locale}-IN`, { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "—";
  const money = (v: string | null) => (v === null ? "—" : rupees(Number(v)));
  const count = (v: string | null) => (v === null ? "—" : Number(v).toLocaleString("en-IN"));
  const plain = (v: string | null) => (v && v.trim() !== "" ? v : "—");

  const ITEM = new Set(["item_added", "item_removed", "quantity", "rate"]);
  const itemKey = (c: Change) => c.productId ?? `name:${c.itemName ?? ""}`;
  // the old struck off, the new beside it
  const change = (old: ReactNode, now: ReactNode) => (
    <span className="flex flex-wrap items-baseline justify-end gap-x-2 font-semibold">
      <s className="font-normal opacity-60">{old}</s>
      <span>{now}</span>
    </span>
  );
  // an item's change on the right, the old struck off and the new beside it: a rate in rupees, a quantity as a number
  // (an item added: from 0; removed: to 0)
  const itemChange = (c: Change) =>
    c.field === "rate" ? change(money(c.from), money(c.to)) : change(count(c.from ?? "0"), count(c.to ?? "0"));

  return (
    <section className={className}>
      <h2 className="text-xs font-semibold uppercase tracking-[0.08em] opacity-60">{th("title")}</h2>
      <ul className="flex flex-col">
        {edits.map((e) => {
          const items = [...new Map(e.changes.filter((c) => ITEM.has(c.field)).map((c) => [itemKey(c), c])).values()];
          const others = e.changes.filter((c) => !ITEM.has(c.field));
          return (
            <li key={e.editId} className="flex flex-col gap-2 border-t border-chestnut/15 py-3 first:border-t-0 first:pt-0 last:pb-0">
              {/* by whom, then when */}
              <ByWhen by={titleCase(e.byName)} at={when(e.at)} />
              <dl className="tabular flex flex-col gap-2 text-sm">
                {/* each item: its particulars left, its changes right */}
                {items.map((first) => {
                  const p = particulars(first);
                  return (
                    <div key={itemKey(first)} className="flex items-start justify-between gap-3">
                      <dt className="min-w-0">
                        {p.top && <span className="block text-xs opacity-70">{p.top}</span>}
                        {p.name}
                      </dt>
                      <dd className="flex shrink-0 flex-col items-end gap-0.5">
                        {e.changes
                          .filter((c) => ITEM.has(c.field) && itemKey(c) === itemKey(first))
                          .map((c) => (
                            <span key={c.field}>{itemChange(c)}</span>
                          ))}
                      </dd>
                    </div>
                  );
                })}
                {/* the order's own: label left, the change right */}
                {others.map((c) => {
                  const show =
                    c.field === "expected_delivery" ? day : c.field === "discount" ? money : c.field === "party" ? (v: string | null) => (v ? titleCase(v) : "—") : plain;
                  return (
                    <div key={c.field} className="flex items-baseline justify-between gap-3">
                      <dt className="min-w-0 opacity-70">{c.field === "party" ? t(sale ? "customer" : "supplier") : t(c.field as never)}</dt>
                      <dd className="min-w-0 text-right">{change(show(c.from), show(c.to))}</dd>
                    </div>
                  );
                })}
              </dl>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
