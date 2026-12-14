"use client";

import { useTranslations } from "next-intl";

import { rupees } from "~/lib/format";
import { cn } from "~/lib/utils";

// the filled part's end: a lightning edge, slightly slanted, with a small step in the middle
const BOLT =
  "polygon(0 0, 100% 0, calc(100% - 9px) 46%, calc(100% - 1px) 46%, calc(100% - 12px) 100%, 0 100%)";

// how many of the packs are given so far (shared out among godowns, or a sale order's any-brand item among its brands):
// Dispatched (going out), Placed (into godowns) or Received (an order's item coming in; `way` money: a sale's amount, in ₹) or Paid (a purchase's, in ₹) and Remaining over a thick bar with their numbers inside it, the filled
// part ending in a lightning edge with an ivory line along it. All given: the filled part green, its edge at the right border. More than `total`: what
// the total is (`totalLabel`), and Extra in red. `way` reserved: a sub-category's packs, Reserved and Unreserved, never
// green. `bare`: the bar alone, its two labels said elsewhere (a table's heading)
export function PackBar({
  total,
  added,
  way,
  totalLabel,
  bare = false,
  className,
}: {
  total: number;
  added: number;
  way: "in" | "out" | "received" | "money" | "paid" | "reserved";
  totalLabel: string;
  bare?: boolean;
  className?: string;
}) {
  const t = useTranslations("transactions.sale.packBar");
  const over = added > total;
  const done = added > 0 && added === total;
  const given = t(way === "out" ? "dispatched" : way === "paid" || way === "reserved" ? way : way === "money" || way === "received" ? "received" : "placed");
  const left = { label: over ? totalLabel : given, n: over ? total : added };
  const right = { label: t(over ? "extra" : way === "reserved" ? "unreserved" : "remaining"), n: Math.round(Math.abs(total - added) * 100) / 100 };
  const share = over ? (total / added) * 100 : total > 0 ? (added / total) * 100 : 0;

  // the edge never runs into either number, however little or nearly all is added
  // (money is longer, so a little smaller)
  const money = way === "money" || way === "paid";
  const text = (n: number) => (money ? rupees(n) : n.toLocaleString("en-IN"));
  const room = (n: number) => Math.max(56, 30 + text(n).length * (money ? 9.5 : 11));
  const end = `clamp(${room(left.n)}px, ${share}%, calc(100% - ${room(right.n)}px))`;
  // the filled part: none given, only the edge at the left border; all given, up to the edge at the right border
  const none = added === 0;
  const fill = none ? "14px" : done ? "calc(100% - 8px)" : `calc(${end} + 6px)`;

  return (
    <div className={cn("tabular flex min-w-0 flex-col gap-2", !bare && "pt-1", className)}>
      {!bare && (
        <div className="flex justify-between gap-3 text-[13px]">
          <span className="opacity-75">{left.label}</span>
          <span className={over ? "text-danger" : "opacity-75"}>{right.label}</span>
        </div>
      )}
      <div
        role="progressbar"
        aria-label={given}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={Math.min(added, total)}
        aria-valuetext={`${left.label} ${text(left.n)}, ${right.label} ${text(right.n)}`}
        className={cn(
          "relative h-9 overflow-hidden rounded-control font-heading font-bold",
          money ? "text-base" : "text-lg",
          over ? "bg-danger" : "bg-chestnut/10",
        )}
      >
        {/* the ivory line along the edge, then the filled part over it: always there, so it reads as a
            bar that fills and not a plain row */}
        <div
          className="absolute inset-y-0 left-0 bg-ivory transition-[width] duration-300 motion-reduce:transition-none"
          style={{ width: `calc(${fill} + 8px)`, clipPath: BOLT }}
        />
        <div
          className={cn(
            "absolute inset-y-0 left-0 transition-[width,background-color] duration-300 motion-reduce:transition-none",
            done && way !== "reserved" ? "bg-success" : "bg-chestnut",
          )}
          style={{ width: fill, clipPath: BOLT }}
        />
        {/* (a 0 sits just clear of the edge at its border) */}
        <span className={cn("absolute inset-y-0 leading-9", none ? "left-7" : "left-3 text-ivory")}>{text(left.n)}</span>
        <span className={cn("absolute inset-y-0 leading-9", done ? "right-7" : "right-3", (over || done) && "text-ivory")}>{text(right.n)}</span>
      </div>
    </div>
  );
}
