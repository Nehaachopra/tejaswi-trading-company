import type { ReactNode } from "react";

import { packLabel, titleCase } from "~/lib/format";

// one change: its name, what it was (none: a sum that moved with the edit, the new one alone) and what it is now
export type ChangeRow = { key: string; label: string; old?: string; now: string };
// a product changed, with its changes: "Category | Sub-category" on a small line (when known), then its name
export type ItemChanges = { key: string; top: string | null; name: string; rows: ChangeRow[] };

// a product as its edits name it
export function namesOf(item: {
  category: string;
  subCategory: string;
  title: string;
  packSize: number;
  packSizeCode: Parameters<typeof packLabel>[1];
  packCount: number;
}) {
  return {
    top: item.category
      ? `${titleCase(item.category)}${item.subCategory ? ` | ${titleCase(item.subCategory)}` : ""}`
      : null,
    name: `${titleCase(item.title)} ${packLabel(item.packSize, item.packSizeCode, item.packCount)}`,
  };
}

// a rate kept before GST, with it
export const withGst = (rate: number, gst: number) =>
  Math.round(rate * (1 + gst / 100) * 100 + 1e-6) / 100;

// label left; on the right the old struck off and the new beside it (on a phone the old above the new)
export function ChangeLine({ row, className = "" }: { row: ChangeRow; className?: string }) {
  const { old, now }: { old?: ReactNode; now: ReactNode } = row;
  return (
    <div className={`flex items-baseline justify-between gap-3 ${className}`}>
      <dt className="min-w-0 opacity-70">{row.label}</dt>
      <dd className="min-w-0 text-right">
        <span className="flex flex-wrap items-baseline justify-end gap-x-2 font-semibold max-sm:flex-col max-sm:items-end">
          {/* (nothing there before: the new one alone, never a dash, which reads as minus) */}
          {old !== undefined && old !== "" && old !== "—" && <s className="font-normal opacity-60">{old}</s>}
          <span>{now}</span>
        </span>
      </dd>
    </div>
  );
}

// what one edit changed (an order's, a sale's or a purchase's), shown in History under its Edited row once unfolded:
// each product changed, its names on top, then a row for each change; then the rest, a row each. A line between each
// product and each of the rest
export function ChangeList({ items, others }: { items: ItemChanges[]; others: ChangeRow[] }) {
  return (
    <dl className="tabular mt-1.5 flex flex-col divide-y divide-chestnut/15 border-t border-chestnut/15 text-sm">
      {items.map((p) => (
        <div key={p.key} className="flex flex-col gap-1 py-2">
          <p className="min-w-0 font-semibold">
            {p.top && <span className="block text-xs font-normal opacity-70">{p.top}</span>}
            {p.name}
          </p>
          {p.rows.map((r) => (
            <ChangeLine key={r.key} row={r} />
          ))}
        </div>
      ))}
      {others.map((r) => (
        <ChangeLine key={r.key} row={r} className="py-2" />
      ))}
    </dl>
  );
}
