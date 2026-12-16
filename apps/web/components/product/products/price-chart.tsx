"use client";

import { useLocale, useTranslations } from "next-intl";
import { useId, useState } from "react";

import { Spinner } from "~/components/ui/icons/spinner";
import { rupees } from "~/lib/format";
import { usePriceHistory } from "~/providers/products";

// the drawing's own units; it scales to the card's width
const W = 160;
const H = 80;
const PAD = { top: 8, right: 8, bottom: 16, left: 8 };
// with a ₹ scale, the room on the left for its figures
const AXIS = 30;

// a figure on the ₹ scale: whole rupees, or with paise when the range is too narrow to tell them apart
const axisFigure = (v: number, range: number) =>
  `${v < 0 ? "−" : ""}₹${Math.abs(v).toLocaleString("en-IN", { maximumFractionDigits: range < 3 ? 2 : 0 })}`;

// a smooth line through the points that never overshoots them (monotone cubic, Fritsch–Carlson),
// so a price that only went up never dips on the way
function smoothPath(pts: { x: number; y: number }[]) {
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M${pts[0]!.x},${pts[0]!.y}`;
  const n = pts.length;
  const dx = pts.slice(1).map((p, i) => p.x - pts[i]!.x);
  const slope = pts.slice(1).map((p, i) => (p.y - pts[i]!.y) / (dx[i] || 1));
  const tangent = pts.map((_, i) => {
    if (i === 0) return slope[0]!;
    if (i === n - 1) return slope[n - 2]!;
    const a = slope[i - 1]!;
    const b = slope[i]!;
    return a * b <= 0
      ? 0
      : (3 * (dx[i - 1]! + dx[i]!)) /
          ((2 * dx[i]! + dx[i - 1]!) / a + (dx[i]! + 2 * dx[i - 1]!) / b);
  });
  let d = `M${pts[0]!.x},${pts[0]!.y}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i]! / 3;
    d += `C${pts[i]!.x + h},${pts[i]!.y + tangent[i]! * h} ${pts[i + 1]!.x - h},${pts[i + 1]!.y - tangent[i + 1]! * h} ${pts[i + 1]!.x},${pts[i + 1]!.y}`;
  }
  return d;
}

// one pack size's last 5 saved price changes; only saved prices, never the one being typed. One price alone (the
// first one, set when the pack size was added) is no history yet
export function PriceChart({ productId }: { productId: string }) {
  const t = useTranslations("products.items.chart");
  const history = usePriceHistory(productId);
  const points = (history.history?.prices ?? []).map((p) => ({ at: p.at, value: p.priceAfterGst }));
  return (
    <HistoryChart
      pending={history.loading}
      points={points}
      least={2}
      empty={t("empty")}
      summary={(price) => t("summary", { price })}
      yAxis
    />
  );
}

// figures over time as a smooth line with a fade under it (price history, cost history …). Only the first and last
// dates are written; a tap or hover shows a point's figure. Fewer than `least` points: the `empty` line instead
export function HistoryChart({
  pending,
  points,
  least = 1,
  empty,
  summary,
  yAxis = false,
  start = false,
  monthly = false,
  wide = false,
}: {
  // one point per month (a balance at each month end): the dates under the line read as the month alone, "April"
  monthly?: boolean;
  // a wider drawing (a ledger's balance by month), its text the same size
  wide?: boolean;
  // on the left of its space (a page head's insights), not centred
  start?: boolean;
  // a ₹ scale on the left (three figures with faint lines across), to gauge the prices against
  yAxis?: boolean;
  pending: boolean;
  points: { at: string; value: number }[];
  least?: number;
  empty: string;
  summary: (latest: string) => string;
}) {
  const locale = useLocale();
  const fadeId = useId();
  // one point alone: the mask that fades its short offshoot out to the right
  const tailId = useId();
  const [tip, setTip] = useState<number | null>(null);
  // the drawing's width, and the most it's shown at (wide: the same scale, so its text stays the same size)
  const w = wide ? 220 : W;
  const maxW = wide ? "max-w-[368px]" : "max-w-[268px]";

  if (pending) {
    return (
      <div className={`${start ? "" : "mx-auto "}grid h-20 w-full ${maxW} place-items-center text-chestnut/70`}>
        <Spinner />
      </div>
    );
  }

  // dates in words, the Indian way round: 22 Oct 2026
  const day = (at: string) =>
    new Date(at).toLocaleDateString(`${locale}-IN`, {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "Asia/Kolkata",
    });
  // a month alone: April
  const month = (at: string) =>
    new Date(at).toLocaleDateString(`${locale}-IN`, { month: "long", timeZone: "Asia/Kolkata" });
  const pts = points.map((p) => ({ label: day(p.at), axis: monthly ? month(p.at) : day(p.at), value: p.value }));
  const latest = pts[pts.length - 1]?.value;
  if (pts.length < least)
    return <p className={`py-4 ${start ? "text-left" : "text-center"} text-xs text-chestnut/60`}>{empty}</p>;

  // the scales: one price alone sits in the middle; prices get a little room above and below
  const values = pts.map((p) => p.value);
  const pad = (Math.max(...values) - Math.min(...values)) * 0.15 || Math.max(...values) * 0.1 || 1;
  // never below nothing, unless a figure is (a balance the other way), so every point stays inside the drawing
  const lo = Math.min(...values) < 0 ? Math.min(...values) - pad : Math.max(0, Math.min(...values) - pad);
  const hi = Math.max(...values) + pad;
  // with the ₹ scale, the line starts after its figures
  // (wide enough for its longest figure, about 3.9 units a character at its size, so none pokes out on the left)
  const longest = Math.max(...[lo, (lo + hi) / 2, hi].map((v) => axisFigure(v, hi - lo).length));
  const left = yAxis ? Math.max(AXIS, Math.ceil(longest * 3.9) + 4) : PAD.left;
  const x = (i: number) =>
    pts.length === 1
      ? (left + w - PAD.right) / 2
      : left + (i * (w - left - PAD.right)) / (pts.length - 1);
  const y = (v: number) => PAD.top + (1 - (v - lo) / (hi - lo)) * (H - PAD.top - PAD.bottom);

  // the line through the prices, and the same line closed down to the base for the fade
  const line = smoothPath(pts.map((p, i) => ({ x: x(i), y: y(p.value) })));
  const base = H - PAD.bottom;
  const last = pts.length - 1;
  const area = pts.length > 1 ? `${line}L${x(last)},${base}L${x(0)},${base}Z` : "";
  // one point alone: a short flat offshoot to its right, with the fade under it, both fading out at its end, so a
  // lone dot still reads as a line
  const TAIL = 40;
  const lone = pts.length === 1 ? { x: x(0), y: y(pts[0]!.value) } : null;
  const shown = tip == null ? null : pts[tip];

  // never wider than on the price card (300px less its padding): the drawing scales with its width, so a wider
  // card would blow up the dates and points; centred when there's more room
  return (
    <figure className={`relative ${start ? "" : "mx-auto "}w-full ${maxW}`}>
      <svg
        viewBox={`0 0 ${w} ${H}`}
        className="block h-auto w-full overflow-visible"
        role="img"
        aria-label={latest != null ? summary(rupees(latest)) : empty}
      >
        <defs>
          <linearGradient id={fadeId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--color-chestnut)" stopOpacity={0.32} />
            <stop offset="1" stopColor="var(--color-chestnut)" stopOpacity={0} />
          </linearGradient>
          {lone && (
            <linearGradient id={`${tailId}-g`} x1={lone.x} x2={lone.x + TAIL} y1="0" y2="0" gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor="white" stopOpacity={1} />
              <stop offset="1" stopColor="white" stopOpacity={0} />
            </linearGradient>
          )}
          {lone && (
            <mask id={tailId} maskUnits="userSpaceOnUse" x="0" y="0" width={w} height={H}>
              <rect x={lone.x} y="0" width={TAIL} height={H} fill={`url(#${tailId}-g)`} />
            </mask>
          )}
        </defs>
        <line x1={left} x2={w - PAD.right} y1={base} y2={base} className="stroke-chestnut/15" />
        {/* the ₹ scale: the lowest, middle and highest of the range, each with a faint dashed line across */}
        {yAxis &&
          [lo, (lo + hi) / 2, hi].map((v, i) => (
            <g key={i}>
              {i > 0 && (
                <line
                  x1={left}
                  x2={w - PAD.right}
                  y1={y(v)}
                  y2={y(v)}
                  strokeDasharray="2 2"
                  className="stroke-chestnut/15"
                />
              )}
              <text
                x={left - 3}
                y={y(v)}
                textAnchor="end"
                dominantBaseline="middle"
                className="tabular fill-chestnut/60 text-[6.5px] font-medium"
              >
                {axisFigure(v, hi - lo)}
              </text>
            </g>
          ))}
        {/* the first and last dates only */}
        {last === 0 ? (
          <text
            x={x(0)}
            y={H - 3}
            textAnchor="middle"
            className="tabular fill-chestnut/60 text-[7.5px] font-medium"
          >
            {pts[0]!.axis}
          </text>
        ) : (
          <>
            <text
              x={x(0)}
              y={H - 3}
              textAnchor="start"
              className="tabular fill-chestnut/60 text-[7.5px] font-medium"
            >
              {pts[0]!.axis}
            </text>
            <text
              x={x(last)}
              y={H - 3}
              textAnchor="end"
              className="tabular fill-chestnut/60 text-[7.5px] font-medium"
            >
              {pts[last]!.axis}
            </text>
          </>
        )}
        {area && <path d={area} fill={`url(#${fadeId})`} />}
        {/* one point alone: its offshoot and the fade under it */}
        {lone && (
          <g mask={`url(#${tailId})`}>
            <rect x={lone.x} y={lone.y} width={TAIL} height={base - lone.y} fill={`url(#${fadeId})`} />
            <line x1={lone.x} x2={lone.x + TAIL} y1={lone.y} y2={lone.y} className="stroke-chestnut" strokeWidth={2} strokeLinecap="round" />
          </g>
        )}
        <path
          d={line}
          fill="none"
          className="stroke-chestnut"
          strokeWidth={2}
          strokeLinecap="round"
        />
        {pts.map((p, i) => (
          <circle
            key={i}
            cx={x(i)}
            cy={y(p.value)}
            r={4}
            strokeWidth={2}
            className="fill-chestnut stroke-ivory"
          />
        ))}
        {/* wide tap targets, one per point */}
        {pts.map((p, i) => (
          <rect
            key={`hit-${i}`}
            x={x(i) - 12}
            y={PAD.top}
            width={24}
            height={H - PAD.top - PAD.bottom}
            fill="transparent"
            onPointerEnter={() => setTip(i)}
            onPointerDown={() => setTip(i)}
            onPointerLeave={() => setTip(null)}
          />
        ))}
      </svg>
      {/* the point's date and price */}
      {shown && tip != null && (
        <span
          className="tabular pointer-events-none absolute -translate-x-1/2 -translate-y-[120%] whitespace-nowrap rounded-[8px] bg-chestnut px-[7px] py-1 text-[11px] text-ivory"
          style={{ left: `${(x(tip) / w) * 100}%`, top: `${(y(shown.value) / H) * 100}%` }}
        >
          {shown.label}: {rupees(shown.value)}
        </span>
      )}
    </figure>
  );
}
