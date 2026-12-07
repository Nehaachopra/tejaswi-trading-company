"use client";

import {
  ArrowLeft,
  Ban,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Hash,
  MapPin,
  Phone,
  Truck,
} from "lucide-react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { DateInput } from "~/components/ui/date-input";
import { Menu, MenuItem } from "~/components/ui/menu";
import { FILTER_BAR, FILTER_TRIGGER, PAGE } from "~/components/ui/page-styles";
import { Spinner } from "~/components/ui/icons/spinner";
import { titleCase } from "~/lib/format";
import { useLocalLetters } from "~/lib/use-local-letters";
import { cn } from "~/lib/utils";
import { usePurchaseOrders, useSaleOrders } from "~/providers/orders";

import { indiaDay } from "../account/balance";

type Kind = "purchase" | "sale";
type Status = "pending" | "completed" | "cancelled";
type Range = "today" | "week" | "month" | "lastMonth" | "custom";

const STATUSES: Status[] = ["pending", "completed", "cancelled"];
const RANGES: Range[] = ["today", "week", "month", "lastMonth", "custom"];

// each status's colour, for its dot and word
const STATUS_TONE: Record<Status, string> = {
  pending: "text-[#a15c07]",
  completed: "text-success",
  cancelled: "text-chestnut/60",
};

// a day as YYYY-MM-DD, moved by whole days
const shift = (day: string, days: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

// the days a range covers, in India: today, this week (from Monday), this month, last month, or the two days picked
function rangeDays(range: Range | null, picked: { from: string; to: string }) {
  const today = indiaDay(new Date());
  const monthStart = `${today.slice(0, 8)}01`;
  switch (range) {
    case "today":
      return { from: today, to: today };
    case "week":
      return {
        from: shift(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7)),
        to: today,
      };
    case "month":
      return { from: monthStart, to: today };
    case "lastMonth": {
      const lastEnd = shift(monthStart, -1);
      return { from: `${lastEnd.slice(0, 8)}01`, to: lastEnd };
    }
    case "custom":
      return { from: picked.from || undefined, to: picked.to || undefined };
    default:
      return {};
  }
}

// a day as the cards show it: the date, then the day ("13 Nov, Fri")
const dateThenDay = (day: string, locale: string) => {
  const d = new Date(`${day}T12:00:00+05:30`);
  const date = d.toLocaleDateString(`${locale}-IN`, {
    day: "numeric",
    month: "short",
    timeZone: "Asia/Kolkata",
  });
  const weekday = d.toLocaleDateString(`${locale}-IN`, {
    weekday: "short",
    timeZone: "Asia/Kolkata",
  });
  return `${date}, ${weekday}`;
};

// a set filter: ivory, as everywhere
const trigger = (set: boolean) => cn(FILTER_TRIGGER, set && "border-ivory bg-ivory text-chestnut");

// /order/sale and /order/purchase (the admin's), each its own page from the sidebar: the orders taken, as cards,
// newest first; the filters stay under the header: status, the days ordered, then the supplier or customer. A card shows
// its number with its status (the pending dot softly glowing), who it's with, the day it was ordered and how many
// products; tapping it opens the order
export function OrdersBoard({ kind }: { kind: Kind }) {
  const t = useTranslations("orders");
  const tl = useTranslations("orders.list");
  const locale = useLocale();
  const [status, setStatus] = useState<Status | null>(null);
  const [range, setRange] = useState<Range | null>(null);
  const [picked, setPicked] = useState({ from: "", to: "" });
  // the town of who it's with (their default address, or the one kept on a sale order)
  const [town, setTown] = useState<string | null>(null);
  // names and towns in the app's letters
  const local = useLocalLetters();

  // the filters the server applies; the town is picked from what came back
  const filters = { ...(status ? { status } : {}), ...rangeDays(range, picked) };
  const purchases = usePurchaseOrders(filters, kind === "purchase");
  const sales = useSaleOrders(filters, kind === "sale");
  const list = kind === "purchase" ? purchases : sales;

  // every order the same way: its number, status, who it's with (their phone and town), when and how many products
  const orders = (
    kind === "purchase"
      ? (purchases.orders ?? []).map((o) => ({ ...o, who: o.party.name, phone: o.phone }))
      : (sales.orders ?? []).map((o) => ({ ...o, who: o.customer.name, phone: o.customer.phone }))
  ).map((o) => ({
    id: o.id,
    orderId: o.orderId,
    status: o.status,
    orderDate: o.orderDate,
    itemCount: o.itemCount,
    who: o.who,
    phone: o.phone,
    city: o.city,
  }));
  // the towns in the list, A to Z (the same town however it was typed)
  const towns = [
    ...new Map(
      orders.filter((o) => o.city).map((o) => [o.city!.trim().toLowerCase(), o.city!.trim()]),
    ).entries(),
  ].sort((a, b) => a[0].localeCompare(b[0]));
  const shown = town ? orders.filter((o) => o.city?.trim().toLowerCase() === town) : orders;
  const townName = towns.find(([key]) => key === town)?.[1];

  return (
    <main className={`${PAGE} pb-16`}>
      <h1 className="sr-only">{tl(kind === "sale" ? "saleOrders" : "purchaseOrders")}</h1>
      {/* back to Orders' two tiles, starting where the filters start */}
      <div className="mx-auto mb-2 w-full max-w-2xl">
        <Link
          href="/order"
          className="flex min-h-11 w-fit items-center gap-1.5 text-sm font-medium"
        >
          <ArrowLeft className="size-4" aria-hidden /> {tl("title")}
        </Link>
      </div>

      {/* the filters, under the header while the list scrolls: status, the days ordered, the supplier or customer; in
          the list's own column, as on History (on a phone they scroll sideways) */}
      <div className={FILTER_BAR}>
        <div className="mx-auto flex w-full max-w-2xl flex-nowrap items-center gap-2 overflow-x-auto scrollbar-none">
          <Menu
            label={tl("status")}
            surface="chestnut"
            align="left"
            boxed
            triggerClassName={trigger(status !== null)}
            trigger={
              <>
                <span className="truncate">
                  {status ? tl(`statuses.${status}`) : tl("allStatus")}
                </span>
                <ChevronDown className="size-4 shrink-0" aria-hidden />
              </>
            }
          >
            {(close) =>
              [null, ...STATUSES].map((s) => (
                <MenuItem
                  key={s ?? "all"}
                  selected={status === s}
                  onClick={() => {
                    setStatus(s);
                    close();
                  }}
                >
                  <span className="flex-1">{s ? tl(`statuses.${s}`) : tl("allStatus")}</span>
                  {status === s && <Check className="size-4" aria-hidden />}
                </MenuItem>
              ))
            }
          </Menu>

          <Menu
            label={tl("date")}
            surface="chestnut"
            align="left"
            boxed
            triggerClassName={trigger(range !== null)}
            trigger={
              <>
                <span className="truncate">{range ? tl(`ranges.${range}`) : tl("allDates")}</span>
                <ChevronDown className="size-4 shrink-0" aria-hidden />
              </>
            }
          >
            {(close) =>
              [null, ...RANGES].map((r) => (
                <MenuItem
                  key={r ?? "all"}
                  selected={range === r}
                  onClick={() => {
                    setRange(r);
                    close();
                  }}
                >
                  <span className="flex-1">{r ? tl(`ranges.${r}`) : tl("allDates")}</span>
                  {range === r && <Check className="size-4" aria-hidden />}
                </MenuItem>
              ))
            }
          </Menu>

          {/* the town of who it's with, once there's more than one */}
          {towns.length > 1 && (
            <Menu
              label={tl("town")}
              surface="chestnut"
              align="left"
              boxed
              triggerClassName={trigger(town !== null)}
              trigger={
                <>
                  <MapPin className="size-3.5 shrink-0" aria-hidden />
                  <span className="truncate">{townName ? local(townName) : tl("allTowns")}</span>
                  <ChevronDown className="size-4 shrink-0" aria-hidden />
                </>
              }
            >
              {(close) =>
                [
                  [null, tl("allTowns")] as const,
                  ...towns.map(([key, name]) => [key, local(name)] as const),
                ].map(([key, name]) => (
                  <MenuItem
                    key={key ?? "all"}
                    selected={town === key}
                    onClick={() => {
                      setTown(key);
                      close();
                    }}
                  >
                    <span className="flex-1 truncate">{name}</span>
                    {town === key && <Check className="size-4" aria-hidden />}
                  </MenuItem>
                ))
              }
            </Menu>
          )}
        </div>
      </div>

      {/* the days picked and the list: as wide as History's */}
      <div className="mx-auto w-full max-w-2xl">
        {/* two days picked: from and to */}
        {range === "custom" && (
          <div className="mt-2 grid grid-cols-2 gap-2 sm:max-w-md">
            <label className="flex flex-col gap-1.5 text-xs font-semibold">
              {tl("from")}
              <DateInput
                value={picked.from}
                max={picked.to || undefined}
                onChange={(from) => setPicked((p) => ({ ...p, from }))}
                calendarLabel={tl("from")}
                className="min-h-11 rounded-control border border-ivory/40 bg-transparent px-3 text-base font-normal text-ivory"
              />
            </label>
            <label className="flex flex-col gap-1.5 text-xs font-semibold">
              {tl("to")}
              <DateInput
                value={picked.to}
                min={picked.from || undefined}
                onChange={(to) => setPicked((p) => ({ ...p, to }))}
                calendarLabel={tl("to")}
                className="min-h-11 rounded-control border border-ivory/40 bg-transparent px-3 text-base font-normal text-ivory"
              />
            </label>
          </div>
        )}

        {list.loading ? (
          <p className="mt-16 flex items-center justify-center gap-2 text-ivory/70">
            <Spinner /> {tl("loading")}
          </p>
        ) : list.loadFailed ? (
          <p role="alert" className="mt-16 flex items-center justify-center gap-2">
            <CircleAlert className="size-4" aria-hidden /> {tl("loadError")}
          </p>
        ) : shown.length === 0 ? (
          <p className="mt-16 text-center text-ivory/70">{tl("empty")}</p>
        ) : (
          <ul className={cn("mt-3 grid gap-3 sm:grid-cols-2", list.stale && "opacity-60")}>
            {shown.map((o) => (
              // the whole card opens the order (its link stretched over it); Record arrival or dispatch sits above that
              <li
                key={o.id}
                className={cn(
                  "on-ivory relative flex flex-col gap-2.5 rounded-control bg-ivory p-3.5 text-chestnut",
                  o.status === "cancelled" && "opacity-65",
                )}
              >
                {/* the day it was ordered then its number (smaller than who it's with, muted), and its status with its sign:
                  a softly glowing dot while pending, a tick once completed, a crossed circle when cancelled */}
                <span className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 flex-wrap items-center gap-x-4 text-xs font-semibold text-chestnut/60">
                    <span className="flex gap-1">
                      <Calendar className="size-3.5" aria-hidden />
                      {dateThenDay(o.orderDate, locale)}
                    </span>
                    <span className="flex gap-1">
                      <Hash className="size-3.5" aria-hidden />
                      {o.orderId}
                    </span>
                  </span>
                  <span
                    className={cn(
                      "flex shrink-0 items-center gap-1.5 text-xs font-semibold",
                      STATUS_TONE[o.status],
                    )}
                  >
                    {o.status === "pending" ? (
                      <span className="status-glow size-2 rounded-full bg-current" aria-hidden />
                    ) : o.status === "completed" ? (
                      <Check className="size-3.5" strokeWidth={3} aria-hidden />
                    ) : (
                      <Ban className="size-3.5" strokeWidth={2.5} aria-hidden />
                    )}
                    {tl(`statuses.${o.status}`)}
                  </span>
                </span>
                {/* who it's with: the link that opens the order; under it their phone and town */}
                <span className="my-2 flex min-w-0 flex-col gap-0.5">
                  <Link
                    href={`/order/${kind}/${o.id}`}
                    className="truncate text-base font-bold after:absolute after:inset-0 after:rounded-control"
                  >
                    {titleCase(o.who)}
                  </Link>
                  {(o.phone || o.city) && (
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs opacity-70">
                      {o.phone && (
                        <span className="tabular inline-flex items-center gap-1 whitespace-nowrap">
                          <Phone className="size-3" aria-hidden /> +91 {o.phone}
                        </span>
                      )}
                      {o.city && (
                        <span className="inline-flex min-w-0 items-center gap-1">
                          <MapPin className="size-3 shrink-0" aria-hidden />{" "}
                          <span className="truncate leading-normal">{local(o.city)}</span>
                        </span>
                      )}
                    </span>
                  )}
                </span>
                {/* how many products; at the right end, while pending, Record arrival (purchase) or dispatch (sale), then the arrow */}
                <span className="flex min-h-9 items-center justify-between gap-3 border-t border-chestnut/15 pt-2.5 text-sm">
                  <span className="flex items-baseline gap-2">
                    <span className="opacity-70">{tl("products")}</span>
                    <span className="tabular font-semibold">{o.itemCount}</span>
                  </span>
                  {/* at the right end: Record dispatch or arrival while pending, then an arrow, as the card opens the order */}
                  <span className="flex items-center gap-2">
                    {o.status === "pending" && (
                      // a sale order: the sale, as a dispatch on it; a purchase order: the purchase, as an arrival on it
                      <Link
                        href={`/transaction/${kind === "sale" ? "sale" : "purchase"}?order=${o.id}`}
                        className="relative z-10 flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-control bg-chestnut px-3 text-xs font-semibold text-ivory"
                      >
                        <Truck className="size-3.5 shrink-0" aria-hidden />
                        {t(kind === "sale" ? "page.recordDispatch" : "page.recordArrival")}
                      </Link>
                    )}
                    <ChevronRight className="size-5 shrink-0 opacity-60" aria-hidden />
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
