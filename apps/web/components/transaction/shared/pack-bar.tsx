"use client";

import { useTranslations } from "next-intl";
import { Coin } from "~/components/ui/icons/coin";

import { Godown } from "~/components/ui/icons/godown";
import { TreasuryDoor } from "~/components/ui/icons/treasury-door";
import { rupees } from "~/lib/format";
import { cn } from "~/lib/utils";

// the filled part's end: a lightning edge, slightly slanted, with a small step in the middle
const BOLT =
  "polygon(0 0, 100% 0, calc(100% - 9px) 46%, calc(100% - 1px) 46%, calc(100% - 12px) 100%, 0 100%)";
// a door bar's end (treasury, godown): an arrow point the way the money or packs go, out of the door (left to right) or
// into it (from the right)
const ARROW_OUT = "polygon(0 0, calc(100% - 14px) 0, 100% 50%, calc(100% - 14px) 100%, 0 100%)";
const ARROW_IN = "polygon(14px 0, 100% 0, 100% 100%, 14px 100%, 0 50%)";

// how many of the packs are given so far (shared out among godowns, or a sale order's any-brand item among its brands):
// Dispatched (going out), Placed (into godowns) or Received (an order's item coming in; `way` money: a sale's amount, in ₹) or Paid (a purchase's, in ₹) and Remaining over a thick bar with their numbers inside it, the filled
// part ending in a lightning edge with an ivory line along it. All given: the filled part green, its edge at the right border. More than `total`: what
// the total is (`totalLabel`), and Extra in red. `way` reserved: a sub-category's packs, Reserved and Unreserved, never
// green. `bare`: the bar alone, its two labels said elsewhere (a table's heading). `door`: what the bar is about beside it,
// on the left, and the filled part ending in an arrow: treasury, our cash and bank (money paid leaves it, the bar as
// ever, left to right; money received comes into it, the bar flipped: filling from the right, what's given on the
// right); godown, the godowns (packs going out leave it, left to right; packs coming in, `in`, flipped)
export function PackBar({
  total,
  added,
  way,
  totalLabel,
  bare = false,
  door,
  className,
}: {
  total: number;
  added: number;
  way: "in" | "out" | "received" | "money" | "paid" | "reserved";
  totalLabel: string;
  bare?: boolean;
  door?: "treasury" | "godown";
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
  // a door bar with money or packs coming in fills from the right: the sides swap
  const flip = door === "treasury" ? way === "money" || way === "received" : door === "godown" && way === "in";
  const from = flip ? "right" : "left";
  const edge = door ? (flip ? ARROW_IN : ARROW_OUT) : BOLT;
  const labels = [
    <span key="given" className="opacity-75">{left.label}</span>,
    <span key="left" className={over ? "text-danger" : "opacity-75"}>{right.label}</span>,
  ];

  const bar = (
    <div className={cn("tabular flex min-w-0 flex-col gap-2", door ? "flex-1" : className, !bare && "pt-1")}>
      {!bare && (
        <div className="flex justify-between gap-3 text-[13px]">{flip ? labels.reverse() : labels}</div>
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
          className="absolute inset-y-0 bg-ivory transition-[width] duration-300 motion-reduce:transition-none"
          style={{ [from]: 0, width: `calc(${fill} + 8px)`, clipPath: edge }}
        />
        <div
          className={cn(
            "absolute inset-y-0 transition-[width,background-color] duration-300 motion-reduce:transition-none",
            done && way !== "reserved" ? "bg-success" : "bg-chestnut",
          )}
          style={{ [from]: 0, width: fill, clipPath: edge }}
        />
        {/* (a 0 sits just clear of the edge at its border; flipped, the given amount on the right) */}
        <span
          className={cn("absolute inset-y-0 leading-9", !none && "text-ivory")}
          style={{ [from]: none ? "1.75rem" : "0.75rem" }}
        >
          {text(left.n)}
        </span>
        <span
          className={cn("absolute inset-y-0 leading-9", (over || done) && "text-ivory")}
          style={{ [flip ? "left" : "right"]: done ? "1.75rem" : "0.75rem" }}
        >
          {text(right.n)}
        </span>
      </div>
    </div>
  );
  if (!door) return bar;
  // the door, as tall as the bar, level with it under the labels
  const Icon = door === "treasury" ? Coin : Godown;
  return (
    <div className={cn("flex min-w-0 items-end gap-3", className)}>
      <Icon label={t(door)} className="size-7 shrink-0 text-chestnut" />
      {bar}
    </div>
  );
}
