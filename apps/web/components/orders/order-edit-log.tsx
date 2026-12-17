"use client";

import { useLocale, useTranslations } from "next-intl";

import { rupees, titleCase } from "~/lib/format";

import { ChangeList, withGst } from "../history/change-list";
import type { OrderDoc } from "../transaction/order/doc-data";

type Edit = OrderDoc["order"]["edits"][number];
type Change = Edit["changes"][number];

// an item as the order's document names it: "Category | Sub-category" on a small line (when known), then its name
// (its GST %, when known: the price is shown with GST)
export type Particulars = { top: string | null; name: string; gst: number | null };

// what one edit changed, shown in History under its Edited row once unfolded: each item changed with its particulars on
// top, then a row for each change (Quantity, Price + GST); then who it's with, the expected day and remarks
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
  const count = (v: string | null) => Number(v ?? 0).toLocaleString("en-IN");
  const plain = (v: string | null) => (v && v.trim() !== "" ? v : "—");
  // a price with GST, as the order's form asks it, from the row's GST %; before GST only when that isn't known
  const price = (v: string | null, gst: number | null) =>
    v === null ? "—" : rupees(gst === null ? Number(v) : withGst(Number(v), gst));

  const ITEM = new Set(["item_added", "item_removed", "quantity", "rate"]);
  const itemKey = (c: Change) => c.productId ?? `name:${c.itemName ?? ""}`;
  const items = [
    ...new Map(e.changes.filter((c) => ITEM.has(c.field)).map((c) => [itemKey(c), c])).values(),
  ];
  return (
    <ChangeList
      items={items.map((first) => {
        const p = particulars(first);
        return {
          key: itemKey(first),
          top: p.top,
          name: p.name,
          // ("Purchase price + GST" on a purchase order, so it isn't read as the selling price; an item added goes from 0,
          // one removed to 0)
          rows: e.changes
            .filter((c) => ITEM.has(c.field) && itemKey(c) === itemKey(first))
            .map((c) =>
              c.field === "rate"
                ? {
                    key: c.field,
                    label: t(p.gst === null ? "rate" : sale ? "priceGst" : "purchasePriceGst"),
                    old: price(c.from, p.gst),
                    now: price(c.to, p.gst),
                  }
                : { key: c.field, label: t("quantity"), old: count(c.from), now: count(c.to) },
            ),
        };
      })}
      others={e.changes
        .filter((c) => !ITEM.has(c.field))
        .map((c) => {
          const show =
            c.field === "expected_delivery"
              ? day
              : c.field === "party"
                ? (v: string | null) => (v ? titleCase(v) : "—")
                : plain;
          return {
            key: c.field,
            label: c.field === "party" ? t(sale ? "customer" : "supplier") : t(c.field as never),
            old: show(c.from),
            now: show(c.to),
          };
        })}
    />
  );
}
