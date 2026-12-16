"use client";

import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { rupees, titleCase } from "~/lib/format";

import type { OrderDoc } from "../transaction/order/doc-data";

type Edit = OrderDoc["order"]["edits"][number];
type Change = Edit["changes"][number];

// an item as the order's document names it: "Category | Sub-category" on a small line (when known), then its name
// (its GST %, when known: the price is shown with GST)
export type Particulars = { top: string | null; name: string; gst: number | null };

// what one edit changed, shown in History under its Edited row once unfolded: each item changed with its particulars on
// top, then a row for each change (Quantity, Price + GST), label left and on the right the old struck off and the new
// beside it; then who it's with, the expected day and remarks, a row each the same way. A line between each product (and
// each of the order's own changes)
export function EditChanges({
  edit: e,
  particulars,
  sale,
}: {
  edit: Edit;
  particulars: (c: Change) => Particulars;
  sale: boolean;
}) {
  const t = useTranslations("orders.editLog");
  const locale = useLocale();
  // a day in words, a sum in rupees, a count, anything empty as a dash
  const day = (v: string | null) =>
    v
      ? new Date(`${v}T12:00:00+05:30`).toLocaleDateString(`${locale}-IN`, {
          day: "numeric",
          month: "short",
          year: "numeric",
          timeZone: "Asia/Kolkata",
        })
      : "—";
  const money = (v: string | null) => (v === null ? "—" : rupees(Number(v)));
  const count = (v: string | null) => (v === null ? "—" : Number(v).toLocaleString("en-IN"));
  const plain = (v: string | null) => (v && v.trim() !== "" ? v : "—");

  const ITEM = new Set(["item_added", "item_removed", "quantity", "rate"]);
  const itemKey = (c: Change) => c.productId ?? `name:${c.itemName ?? ""}`;
  // the old struck off, the new beside it (on a phone the old above the new); none before: the new alone, on the
  // label's line
  const change = (old: ReactNode, now: ReactNode) => (
    <span className="flex flex-wrap items-baseline justify-end gap-x-2 font-semibold max-sm:flex-col max-sm:items-end">
      {old !== "" && old !== null && old !== undefined && (
        <s className="font-normal opacity-60">{old}</s>
      )}
      <span>{now}</span>
    </span>
  );
  // an item's change, a row each, label left and the change right: Quantity (an item added from 0, removed to 0), and
  // its price with GST, as the order's form asks it, from the row's GST % ("Purchase price + GST" on a purchase order,
  // so it isn't read as the selling price); before GST only when the GST % isn't known
  const withGst = (v: string | null, gst: number | null) =>
    v === null || gst === null
      ? v
      : (Math.round(Number(v) * (1 + gst / 100) * 100 + 1e-6) / 100).toFixed(2);
  const itemRows = (c: Change, gst: number | null) =>
    c.field === "rate"
      ? {
          label: t(gst === null ? "rate" : sale ? "priceGst" : "purchasePriceGst"),
          value: change(money(withGst(c.from, gst)), money(withGst(c.to, gst))),
        }
      : { label: t("quantity"), value: change(count(c.from ?? "0"), count(c.to ?? "0")) };

  const items = [
    ...new Map(e.changes.filter((c) => ITEM.has(c.field)).map((c) => [itemKey(c), c])).values(),
  ];
  const others = e.changes.filter((c) => !ITEM.has(c.field));
  return (
    <dl className="tabular mt-1.5 flex flex-col divide-y divide-chestnut/15 border-t border-chestnut/15 text-sm">
      {/* each item: its particulars on top, then a row for each change, label left and the change right */}
      {items.map((first) => {
        const p = particulars(first);
        return (
          <div key={itemKey(first)} className="flex flex-col gap-1 py-2">
            <p className="min-w-0 font-semibold">
              {p.top && <span className="block text-xs font-normal opacity-70">{p.top}</span>}
              {p.name}
            </p>
            {e.changes
              .filter((c) => ITEM.has(c.field) && itemKey(c) === itemKey(first))
              .map((c) => {
                const row = itemRows(c, p.gst);
                return (
                  <div key={c.field} className="flex items-baseline justify-between gap-3">
                    <dt className="min-w-0 opacity-70">{row.label}</dt>
                    <dd className="min-w-0 text-right">{row.value}</dd>
                  </div>
                );
              })}
          </div>
        );
      })}
      {/* the order's own: label left, the change right */}
      {others.map((c) => {
        const show =
          c.field === "expected_delivery"
            ? day
            : c.field === "party"
              ? (v: string | null) => (v ? titleCase(v) : "—")
              : plain;
        return (
          <div key={c.field} className="flex items-baseline justify-between gap-3 py-2">
            <dt className="min-w-0 opacity-70">
              {c.field === "party" ? t(sale ? "customer" : "supplier") : t(c.field as never)}
            </dt>
            <dd className="min-w-0 text-right">{change(show(c.from), show(c.to))}</dd>
          </div>
        );
      })}
    </dl>
  );
}
