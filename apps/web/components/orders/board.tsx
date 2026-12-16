"use client";

import {
  ArrowLeft,
  Ban,
  Calendar,
  Check,
  CircleAlert,
  Hash,
  MapPin,
  Phone,
  Truck,
} from "lucide-react";
import Link from "~/components/ui/app-link";
import { TileArrow } from "~/components/ui/tile-arrow";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { DateRangeFilter, type Range, rangeDays } from "~/components/ui/date-range-filter";
import { FilterPick, ListBar } from "~/components/ui/list-bar";
import { ICON_SPOT, PAGE } from "~/components/ui/page-styles";
import { Spinner } from "~/components/ui/icons/spinner";
import { dateThenDay, titleCase } from "~/lib/format";
import { useLocalLetters } from "~/lib/use-local-letters";
import { GlowDot, PENDING_TONE } from "~/components/ui/glow-dot";
import { cn } from "~/lib/utils";
import { useDispatching } from "~/providers/dispatching";
import { usePurchaseOrders, useSaleOrders } from "~/providers/orders";

import { DispatchingLine } from "./dispatching-line";

type Kind = "purchase" | "sale";
type Status = "pending" | "completed" | "cancelled";

const STATUSES: Status[] = ["pending", "completed", "cancelled"];

// each status's colour, for its dot and word
const STATUS_TONE: Record<Status, string> = {
  pending: PENDING_TONE,
  completed: "text-success",
  cancelled: "text-chestnut/60",
};

// /order/sale and /order/purchase (the admin's), each its own page from the sidebar: the orders taken, as cards,
// newest first; the filters stay under the header: status, the days ordered, then the supplier or customer. A card shows
// its number with its status (the pending dot softly glowing), who it's with, the day it was ordered and how many
// products; tapping it opens the order
export function OrdersBoard({ kind }: { kind: Kind }) {
  const t = useTranslations("orders");
  const tl = useTranslations("orders.list");
  const locale = useLocale();
  // pending orders first shown; Clear shows them all
  const [status, setStatus] = useState<Status | null>("pending");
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
  const dispatching = useDispatching(kind === "sale");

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
    // its products still to go out (a sale order) or to come (a purchase order)
    left: o.remainingCount,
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
  // the search: the order's number, who it's with, their phone or town
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const shown = orders
    .filter((o) => !town || o.city?.trim().toLowerCase() === town)
    .filter(
      (o) =>
        query === "" ||
        [o.orderId, o.who, o.phone ?? "", o.city ?? ""].some((v) =>
          v.toLowerCase().includes(query),
        ),
    );

  return (
    <main className={`${PAGE} pb-16 flex flex-col gap-3 justify-stretch items-stretch`}>
      <h1 className="sr-only">{tl(kind === "sale" ? "saleOrders" : "purchaseOrders")}</h1>
      {/* back to Orders' two tiles, starting where the filters start */}
      <div className="w-full">
        <Link
          href="/order"
          className="flex min-h-11 w-fit items-center gap-1.5 text-sm font-medium"
        >
          <ArrowLeft className="size-4" aria-hidden /> {tl("title")}
        </Link>
      </div>

      {/* how many orders are listed, then the filters (status, the days ordered with From and To for picked days, the
          town) and the search */}
      <ListBar
        count={list.loading ? null : shown.length}
        countLabel={tl("countLabel", { count: shown.length })}
        filters={
          <>
            <FilterPick
              label={tl("status")}
              allLabel={tl("allStatus")}
              value={status}
              options={STATUSES.map((s) => ({ key: s, label: tl(`statuses.${s}`) }))}
              onPick={setStatus}
            />
            <DateRangeFilter
              label={tl("date")}
              allLabel={tl("allDates")}
              range={range}
              onRange={setRange}
              picked={picked}
              onPicked={setPicked}
            />
            {/* the town of who it's with, once there's more than one */}
            {towns.length > 1 && (
              <FilterPick
                label={tl("town")}
                allLabel={tl("allTowns")}
                value={town}
                options={towns.map(([key, name]) => ({ key, label: local(name) }))}
                onPick={setTown}
              />
            )}
          </>
        }
        search={{ label: tl("search"), value: search, onChange: setSearch }}
      />

      {/* the list: as wide as History's */}
      <div className="mx-auto w-full">
        {list.loading ? (
          <p className="mt-16 flex items-center justify-center gap-2 text-ivory/70">
            <Spinner /> {tl("loading")}
          </p>
        ) : list.loadFailed ? (
          <p role="alert" className="mt-16 flex items-center justify-center gap-2">
            <CircleAlert className="size-4" aria-hidden /> {tl("loadError")}
          </p>
        ) : shown.length === 0 ? (
          // (Pending picked: "No pending orders.")
          <p className="mt-16 text-center text-ivory/70">
            {tl(status === "pending" ? "emptyPending" : "empty")}
          </p>
        ) : (
          <ul className={cn("grid gap-3 sm:grid-cols-3", list.stale && "opacity-60")}>
            {shown.map((o) => (
              // the whole card opens the order (its link stretched over it); Record arrival or dispatch sits above that
              <li
                key={o.id}
                className={cn(
                  "arrow-tile on-ivory group relative flex flex-col gap-2.5 rounded-control bg-ivory p-3.5 text-chestnut",
                  o.status === "cancelled" && "opacity-65",
                  // a pending order: the summary ticket's zigzag along its bottom
                  o.status === "pending" && "ticket-bottom",
                )}
              >
                {/* the day it was ordered then its number (smaller than who it's with, muted), and its status with its sign:
                  a softly glowing dot while pending, a tick once completed, a crossed circle when cancelled */}
                <span className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 text-xs font-semibold text-chestnut/60">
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
                      <GlowDot />
                    ) : o.status === "completed" ? (
                      <Check className="size-3.5" strokeWidth={3} aria-hidden />
                    ) : (
                      <Ban className="size-3.5" strokeWidth={2.5} aria-hidden />
                    )}
                    {tl(`statuses.${o.status}`)}
                  </span>
                </span>
                {/* who it's with: the link that opens the order; under it their phone and town. At the right end, who is
                    dispatching it now */}
                <span className="my-2 flex items-start justify-between gap-3">
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <Link
                      href={`/order/${kind}/${o.id}`}
                      className="tile-link truncate text-base font-bold after:absolute after:inset-0 after:rounded-control"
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
                  {o.status === "pending" && (
                    <DispatchingLine names={dispatching.namesOf(o.id)} short />
                  )}
                </span>

                {/* how many products; at the right end, while pending, Record arrival (purchase) or dispatch (sale), then the arrow */}
                <span className="mt-auto flex min-h-9 items-center justify-between gap-3 border-t border-chestnut/15 pt-2.5 text-sm">
                  {/* how many products still have something to go out (a sale order) or to come (a purchase order),
                      only while it's pending (none once completed or cancelled) */}
                  {o.status === "pending" ? (
                    <span className="flex items-baseline gap-2">
                      <span className="opacity-70">{tl("remainingItems")}</span>
                      <span className="tabular font-semibold">{o.left}</span>
                    </span>
                  ) : (
                    <span />
                  )}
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
                    {/* an icon spot: it fills when the tile is hovered */}
                    <span className={`${ICON_SPOT} size-9`}>
                      <TileArrow />
                    </span>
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
