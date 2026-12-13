"use client";

import { useTranslations } from "next-intl";

import { cn } from "~/lib/utils";

// the filled part's end: a lightning edge, slightly slanted, with a small step in the middle
const BOLT =
  "polygon(0 0, 100% 0, calc(100% - 9px) 46%, calc(100% - 1px) 46%, calc(100% - 12px) 100%, 0 100%)";

// how many of the packs are given so far (shared out among godowns, or a sale order's any-brand item among its brands):
// Dispatched (going out) or Placed (coming in) and Remaining over a thick bar with their numbers inside it, the filled
// part ending in a lightning edge with an ivory line along it. All given: the whole bar green. More than `total`: what
// the total is (`totalLabel`), and Extra in red
export function PackBar({
  total,
  added,
  way,
  totalLabel,
  className,
}: {
  total: number;
  added: number;
  way: "in" | "out";
  totalLabel: string;
  className?: string;
}) {
  const t = useTranslations("transactions.sale.packBar");
  const over = added > total;
  const done = added > 0 && added === total;
  const given = t(way === "out" ? "dispatched" : "placed");
  const left = { label: over ? totalLabel : given, n: over ? total : added };
  const right = { label: t(over ? "extra" : "remaining"), n: Math.abs(total - added) };
  const share = over ? (total / added) * 100 : total > 0 ? (added / total) * 100 : 0;

  // the edge never runs into either number, however little or nearly all is added
  const text = (n: number) => n.toLocaleString("en-IN");
  const room = (n: number) => Math.max(56, 30 + text(n).length * 11);
  const end = `clamp(${room(left.n)}px, ${share}%, calc(100% - ${room(right.n)}px))`;

  return (
    <div className={cn("tabular flex min-w-0 flex-col gap-2 pt-1", className)}>
      <div className="flex justify-between gap-3 text-[13px]">
        <span className="opacity-75">{left.label}</span>
        <span className={over ? "text-danger" : "opacity-75"}>{right.label}</span>
      </div>
      <div
        role="progressbar"
        aria-label={given}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={Math.min(added, total)}
        aria-valuetext={`${left.label} ${text(left.n)}, ${right.label} ${text(right.n)}`}
        className={cn(
          "relative h-9 overflow-hidden rounded-control font-heading text-lg font-bold",
          over ? "bg-danger" : done ? "bg-success" : "bg-chestnut/10",
        )}
      >
        {/* the ivory line along the edge, then the filled part over it */}
        {added > 0 && !done && (
          <>
            <div
              className="absolute inset-y-0 left-0 bg-ivory transition-[width] duration-300 motion-reduce:transition-none"
              style={{ width: `calc(${end} + 14px)`, clipPath: BOLT }}
            />
            <div
              className="absolute inset-y-0 left-0 bg-chestnut transition-[width] duration-300 motion-reduce:transition-none"
              style={{ width: `calc(${end} + 6px)`, clipPath: BOLT }}
            />
          </>
        )}
        <span className={cn("absolute inset-y-0 left-3 leading-9", added > 0 && "text-ivory")}>{text(left.n)}</span>
        <span className={cn("absolute inset-y-0 right-3 leading-9", (over || done) && "text-ivory")}>{text(right.n)}</span>
      </div>
    </div>
  );
}
