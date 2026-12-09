"use client";

import { useState } from "react";

import { cn } from "~/lib/utils";

// eight hues, checked to read apart (colour-blind too) on the ivory card
const HUES = [
  "#257de0",
  "#f47230",
  "#00b894",
  "#f2a600",
  "#ee7fac",
  "#008a17",
  "#6a4ce2",
  "#ec4647",
];
const OTHER = "color-mix(in srgb, var(--color-chestnut) 35%, transparent)";

const indian = (n: number) => n.toLocaleString("en-IN");

// one slice of the pie, from angle a to b (0 at the top, clockwise), in a 100 × 100 box
function slice(a: number, b: number) {
  const point = (t: number) => {
    const r = (t - 0.25) * 2 * Math.PI;
    return `${50 + 48 * Math.cos(r)} ${50 + 48 * Math.sin(r)}`;
  };
  return `M50 50 L${point(a)} A48 48 0 ${b - a > 0.5 ? 1 : 0} 1 ${point(b)} Z`;
}

// colour: a part's own hue (Dues' overdue red), else one by its key
export type PiePart = { key: string; name: string; quantity: number; colour?: string };

// a pie with its legend on the right (a swatch, the name, the quantity and its share, largest first, then Total), for
// an insights card (the Categories page's, by category; the Stock page's, by godown). A part keeps its hue by its key
// (a to z), not by how much it holds, so it doesn't change colour as stock moves; past eight, the rest fold into
// `otherLabel`. Hovering a slice or a legend row lights both
export function PieLegend({
  parts,
  loading,
  emptyText,
  otherLabel,
  totalLabel,
  keepEmpty = false,
  prefix = "",
}: {
  parts: PiePart[];
  loading: boolean;
  // said beside an empty ring: nothing held yet, or it couldn't load
  emptyText: string;
  otherLabel: string;
  totalLabel: string;
  // parts at 0 stay in the legend (Dues' Almost due), with no slice
  keepEmpty?: boolean;
  // before each number (₹ on a party's dues)
  prefix?: string;
}) {
  const [lit, setLit] = useState<string | null>(null);

  // hues by key (a to z); the ninth part on goes into Other
  const named = parts.filter((p) => keepEmpty || p.quantity > 0);
  const byKey = named.map((p) => p.key).sort();
  const own = new Set(byKey.length > HUES.length ? byKey.slice(0, HUES.length - 1) : byKey);
  const rows = named
    .filter((p) => own.has(p.key))
    .map((p) => ({ ...p, colour: p.colour ?? HUES[byKey.indexOf(p.key)]! }))
    .sort((a, b) => b.quantity - a.quantity);
  const rest = named.filter((p) => !own.has(p.key)).reduce((s, p) => s + p.quantity, 0);
  if (rest > 0) rows.push({ key: "__other", name: otherLabel, quantity: rest, colour: OTHER });
  const total = rows.reduce((s, r) => s + r.quantity, 0);

  // where each slice starts and ends
  let at = 0;
  const slices = rows.filter((r) => r.quantity > 0).map((r) => {
    const from = at;
    at += r.quantity / total;
    return { ...r, from, to: at };
  });

  return (
    <div className="flex flex-col items-center gap-3 sm:flex-row w-full">
      {/* the pie: slices split by thin ivory gaps; a grey ring while loading or with no stock */}
      <svg viewBox="0 0 100 100" className="size-32 shrink-0" aria-hidden>
        {total === 0 ? (
          <circle
            cx="50"
            cy="50"
            r="48"
            fill="color-mix(in srgb, var(--color-chestnut) 10%, transparent)"
          />
        ) : slices.length === 1 ? (
          <circle cx="50" cy="50" r="48" fill={slices[0]!.colour} />
        ) : (
          slices.map((s) => (
            <path
              key={s.key}
              d={slice(s.from, s.to)}
              fill={s.colour}
              stroke="var(--color-ivory)"
              strokeWidth="1.5"
              strokeLinejoin="round"
              onMouseEnter={() => setLit(s.key)}
              onMouseLeave={() => setLit(null)}
              className={cn("transition-opacity", lit && lit !== s.key && "opacity-35")}
            />
          ))
        )}
      </svg>

      {/* the legend: a swatch, the name, the quantity and its share; never taller than the pie, the rest scrolling */}
      {loading ? (
        <p className="flex-1 text-sm text-chestnut/70">–</p>
      ) : total === 0 ? (
        <p className="flex-1 text-sm text-chestnut/70">{emptyText}</p>
      ) : (
        // the rows scroll; the Total row stays under them, after a line
        <div className="flex max-h-32 min-w-0 flex-1 flex-col self-center text-sm w-full">
          <ul className="flex min-h-0 flex-col overflow-y-auto overscroll-contain">
            {rows.map((r) => (
              <li
                key={r.key}
                onMouseEnter={() => setLit(r.key)}
                onMouseLeave={() => setLit(null)}
                className={cn(
                  "flex shrink-0 items-center gap-2 rounded-md px-1.5 py-1 transition-colors",
                  lit === r.key && "bg-chestnut/6",
                )}
              >
                <span
                  className="size-3 shrink-0 rounded-sm"
                  style={{ background: r.colour }}
                  aria-hidden
                />
                <span className="min-w-0 flex-1 font-medium truncate">{r.name}</span>
                <span className="tabular font-semibold">{prefix}{indian(r.quantity)}</span>
                <span className="tabular w-10 text-right text-xs text-chestnut/70">
                  {Math.round((r.quantity / total) * 100)}%
                </span>
              </li>
            ))}
          </ul>
          {/* Total: every part's quantity added up (no swatch; its space kept so the numbers line up) */}
          <p className="flex shrink-0 items-center gap-2 border-t border-chestnut/15 px-1.5 pt-1.5 font-semibold">
            <span className="size-3 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1 truncate">{totalLabel}</span>
            <span className="tabular">{prefix}{indian(total)}</span>
            <span className="tabular w-10 text-right text-xs font-normal text-chestnut/70">
              100%
            </span>
          </p>
        </div>
      )}
    </div>
  );
}
