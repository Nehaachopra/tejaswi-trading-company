"use client";

import { ArrowLeft, Ban, Calendar, Check, CircleAlert, Download, Hash, MapPin, Pencil, Phone, Truck } from "lucide-react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { ConfirmDialog } from "~/components/ui/confirm-dialog";
import { CopyButton } from "~/components/ui/copy-button";
import { PAGE } from "~/components/ui/page-styles";
import { Spinner } from "~/components/ui/icons/spinner";
import { useSideScroll } from "~/components/ui/use-side-scroll";
import { toast } from "~/components/ui/toast";
import { packLabel, rupees, titleCase } from "~/lib/format";
import { GlowDot, PENDING_TONE } from "~/components/ui/glow-dot";
import { cn } from "~/lib/utils";
import { useCancelOrder, useOrderProducts } from "~/providers/orders";

import { type Pack, type ProductGroup, productTitle } from "../product/products/product-tile";
import { OrderItemCard } from "./order-item-card";
import { type OrderKind, useOrderDoc } from "../transaction/order/doc-data";
import { useLocalLetters } from "~/lib/use-local-letters";
import { OrderEditLog, type Particulars } from "./order-edit-log";

// each status's colour, for its sign and word
const STATUS_TONE = {
  pending: PENDING_TONE,
  completed: "text-success",
  cancelled: "text-chestnut/60",
} as const;

const eyebrow = "text-xs font-semibold uppercase tracking-[0.08em] opacity-60";
// an action by the name: its icon and word; on a phone they share the row under the name; not yet built ones stay faded
const action =
  "flex min-h-11 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-control px-4 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none sm:px-5";
// Edit and Cancel on a phone: only their icon, in a square, so Record keeps its word
const iconOnPhone = "max-sm:size-11 max-sm:flex-none max-sm:px-0";
const card = "on-ivory flex min-w-0 flex-col gap-3 rounded-control bg-ivory p-4 text-chestnut";

// a day as the page shows it: the date, then the day ("13 Nov, Fri"); with the time under it in History
const dateThenDay = (d: Date, locale: string) =>
  `${d.toLocaleDateString(`${locale}-IN`, { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}, ${d.toLocaleDateString(`${locale}-IN`, { weekday: "short", timeZone: "Asia/Kolkata" })}`;
const timeOf = (d: Date, locale: string) =>
  d.toLocaleTimeString(`${locale}-IN`, {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });

// /order/purchase/[id] and /order/sale/[id], opened from a card on the Orders page: the number (with Copy) and the day
// ordered, its status and who it's with; the items as product cards in one sideways-scrolling row (the ordered pack
// sizes, Remaining over a bar, and a History fold of each sale or purchase that moved it); the address (name, phone, address);
// the amount; the history, newest first (each sale or purchase, each edit, the order placed, a cancel); and Cancel order for the admin while
// it's pending. Each dispatch is its own sale (or arrival its own purchase), so there's no amount here
// what rounding an order's total to the rupee added (+) or took off (−): the total less the items, discount and GST
const roundOffOf = (o: { subtotal: number; orderDiscount: number; gstAmount: number; totalAmount: number | null }) =>
  Math.round(((o.totalAmount ?? 0) - (o.subtotal - o.orderDiscount + o.gstAmount)) * 100) / 100;

export function OrderPage({
  kind,
  id,
  isAdmin,
}: {
  kind: OrderKind;
  id: string;
  isAdmin: boolean;
}) {
  const t = useTranslations("orders.page");
  const tl = useTranslations("orders.list");
  const locale = useLocale();
  const read = useOrderDoc(kind, id);
  // the items row: re-measured as the cards come in
  const side = useSideScroll<HTMLUListElement>(read.doc?.order.lines.length ?? 0);
  const catalog = useOrderProducts();
  const cancel = useCancelOrder(kind, id);
  const [asking, setAsking] = useState(false);
  const local = useLocalLetters();

  if (read.loading)
    return (
      <p className="mt-16 flex items-center justify-center gap-2 text-ivory/70">
        <Spinner /> {tl("loading")}
      </p>
    );
  if (read.loadFailed || !read.doc)
    return (
      <p role="alert" className="mt-16 flex items-center justify-center gap-2">
        <CircleAlert className="size-4" aria-hidden /> {t("loadError")}
      </p>
    );

  const { order: o, toName, to } = read.doc;
  // each pack size with its product, for the photo, category and sub-category
  const packs = new Map<string, { group: ProductGroup; pack: Pack }>();
  for (const group of catalog.products ?? [])
    for (const pack of group.packs) packs.set(pack.productId, { group, pack });
  // the order's lines put together by product, in the order first ordered: one card each
  const byProduct = new Map<
    string,
    { key: string; group: ProductGroup | null; lines: (typeof o.lines)[number][] }
  >();
  for (const l of o.lines) {
    // an open row (a sale order's, no brand): a card of its own, by its sub-category
    const group = l.productId ? (packs.get(l.productId)?.group ?? null) : null;
    const key = group?.key ?? l.productId ?? `open:${l.subCategoryId}|${l.packSize}|${l.packSizeCode}|${l.packCount}`;
    const it = byProduct.get(key) ?? { key, group, lines: [] };
    it.lines.push(l);
    byProduct.set(key, it);
  }
  const items = [...byProduct.values()];
  const recordLabel = t(kind === "sale" ? "recordDispatch" : "recordArrival");
  // an item's name with its pack size, as History reads it
  const itemName = (productId: string) => {
    const found = packs.get(productId);
    return found
      ? `${productTitle(found.group)} ${packLabel(found.pack.packSize, found.pack.packSizeCode, found.pack.packCount)}`
      : "";
  };
  // an edited item as the order's document names it: "Category | Sub-category" on top, then its name (a product's from
  // its row, or from the products once its row is gone; a row of any brand by the name the edit kept)
  const particularsOf = (c: { productId: string | null; itemName: string | null }): Particulars => {
    const both = (category: string, sub: string) => (category ? `${titleCase(category)}${sub ? ` | ${titleCase(sub)}` : ""}` : null);
    if (c.productId) {
      const line = o.lines.find((l) => l.productId === c.productId);
      if (line) return { top: both(line.category, line.subCategory), name: `${titleCase(line.title)} ${packLabel(line.packSize, line.packSizeCode, line.packCount)}`, gst: line.gstRate };
      const found = packs.get(c.productId);
      return found
        ? { top: both(found.group.categoryName, found.group.subCategoryName), name: itemName(c.productId), gst: found.pack.gstPercent ?? null }
        : { top: null, name: "—", gst: null };
    }
    const named = (c.itemName ?? "").toLowerCase();
    const line = o.lines.find((l) => !l.productId && l.subCategory && named.startsWith(l.subCategory.toLowerCase()));
    return { top: line ? both(line.category, line.subCategory) : null, name: c.itemName ? titleCase(c.itemName) : "—", gst: line?.gstRate ?? null };
  };
  // History's events after the order was placed, newest first: a cancel, each sale or purchase, each edit
  const events = [
    ...(o.cancelledAt
      ? [
          {
            key: "cancel",
            at: new Date(o.cancelledAt),
            title: t("cancelled"),
            lines: [] as string[],
          },
        ]
      : []),
    ...o.deliveries.map((d) => ({
      key: d.transactionId,
      at: new Date(d.dateTime),
      title: t(kind === "sale" ? "sale" : "purchase", { number: d.assignedId }),
      lines: [
        ...d.items.map((x) => `${itemName(x.productId)}: ${x.quantity}`),
        ...(d.vehicleNumber ? [t("vehicle", { number: d.vehicleNumber })] : []),
      ],
    })),
    ...o.edits.map((e) => ({
      key: e.editId,
      at: new Date(e.at),
      title: t("edited", { name: titleCase(e.byName) }),
      lines: [] as string[],
    })),
  ].sort((x, y) => y.at.getTime() - x.at.getTime());
  const created = new Date(o.createdAt);

  return (
    <main className={`${PAGE} flex flex-col gap-3 pb-16`}>
      <h1 className="sr-only">{o.orderId}</h1>
      <Link
        href={`/order/${kind}`}
        className="flex min-h-11 w-fit items-center gap-1.5 text-sm font-medium"
      >
        <ArrowLeft className="size-4" aria-hidden /> {tl("title")}
      </Link>

      {/* the day ordered and its number (muted, with Copy), its status with its sign; who it's with, and the actions
          under it */}
      <section className={card}>
        <div className="flex items-center justify-between gap-3">
          <span className="flex min-w-0 flex-wrap items-center gap-x-4 text-sm font-semibold text-chestnut/60">
            <span className="flex gap-1 items-center">
              <Calendar className="size-3.5" aria-hidden />
              {dateThenDay(new Date(`${o.orderDate}T12:00:00+05:30`), locale)}
            </span>
            {/* the number with Copy right beside it */}
            <span className="flex items-center">
              <span className="flex gap-1 items-center"><Hash className="size-3.5" aria-hidden />{o.orderId}</span>
              <CopyButton value={o.orderId} />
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
        </div>
        {/* who it's with, on one line; while pending, Record dispatch or arrival, Edit order and Cancel order (the last
            two the admin's): beside it on wider screens, under it on a phone */}
        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p
            className="min-w-0 truncate font-heading text-2xl font-extrabold leading-tight"
            title={titleCase(toName)}
          >
            {titleCase(toName)}
          </p>
            <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs opacity-70">
                                {to.phone && (
                                  <span className="tabular inline-flex items-center gap-1 whitespace-nowrap">
                                    <Phone className="size-3" aria-hidden /> +91 {to.phone}
                                  </span>
                                )}
                                {to.address?.city && (
                                  <span className="inline-flex min-w-0 items-center gap-1">
                                    <MapPin className="size-3 shrink-0" aria-hidden />{" "}
                                    <span className="truncate leading-normal">{local(to.address.city)}</span>
                                  </span>
                                )}
                              </span>
          </div>
          
          <span className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:flex-nowrap">
          {o.status === "pending" && (
            <>
              {/* Record dispatch (a sale order) or arrival (a purchase order): the main action, filled; its page comes next */}
              <Link
                href={`/transaction/${kind === "sale" ? "sale" : "purchase"}?order=${id}`}
                aria-label={recordLabel}
                title={recordLabel}
                className={cn(action, "bg-chestnut text-ivory")}
              >
                <Truck className="size-4 shrink-0" aria-hidden />
                {recordLabel}
              </Link>
              {isAdmin && (
                <>
                  {/* Edit order: the order's form, started from it */}
                  <Link
                    href={`/order/${kind}/${id}/edit`}
                    aria-label={t("editOrder")}
                    title={t("editOrder")}
                    className={cn(
                      action,
                      iconOnPhone,
                      "border border-chestnut/40 hover:bg-chestnut/[0.06]",
                    )}
                  >
                    <Pencil className="size-4 shrink-0" aria-hidden />
                    <span className="max-sm:sr-only">{t("editOrder")}</span>
                  </Link>
                  {/* Cancel order, asked first */}
                  <button
                    type="button"
                    onClick={() => setAsking(true)}
                    aria-label={t("cancelOrder")}
                    title={t("cancelOrder")}
                    className={cn(
                      action,
                      iconOnPhone,
                      "border border-danger text-danger hover:bg-danger/[0.06]",
                    )}
                  >
                    <Ban className="size-4 shrink-0" aria-hidden />
                    <span className="max-sm:sr-only">{t("cancelOrder")}</span>
                  </button>
                </>
              )}
            </>
          )}
            {/* Download order, whatever its status (a cancelled order's document says it was cancelled): its document,
                which opens the print (save as PDF) by itself */}
            <Link
              href={kind === "sale" ? `/order/sale/${id}/document?download=1` : `/transaction/order/${id}/view?download=1`}
              aria-label={t("downloadOrder")}
              title={t("downloadOrder")}
              className={cn(action, iconOnPhone, "border border-chestnut/40 hover:bg-chestnut/[0.06]")}
            >
              <Download className="size-4 shrink-0" aria-hidden />
              <span className="max-sm:sr-only">{t("downloadOrder")}</span>
            </Link>
          </span>
        </div>
      </section>

      {/* the items: one product card per product, in one row that scrolls sideways so what's below stays in view (none
          once cancelled) */}
      {o.status !== "cancelled" && (
      <section className={card}>
        <h2 className={eyebrow}>{t("items")}</h2>
        <ul
          ref={side.ref}
          onScroll={side.onScroll}
          style={side.style}
          className="-mx-1 flex touch-pan-x snap-x gap-2.5 overflow-x-auto overscroll-x-contain px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {items.map((it) => (
            <OrderItemCard
              key={it.key}
              group={it.group}
              lines={it.lines}
              deliveries={o.deliveries}
              emptyNote={t(kind === "sale" ? "nothingOut" : "nothingIn")}
              dayOf={(d) => dateThenDay(d, locale)}
              showShort={kind === "sale" && o.status === "pending"}
            />
          ))}
        </ul>
      </section>
      )}

      <div className="grid items-start gap-3 lg:grid-cols-3">

        {/* a purchase order's amount: the items' value, any discount, the GST, and the total, a labelled row each (none
            on a sale order) */}
        {kind === "purchase" && o.totalAmount !== null && (
        <section className={card}>
          <h2 className={eyebrow}>{t("amount")}</h2>
          <div className="tabular flex flex-col gap-2.5 text-sm">
            <p className="flex items-baseline justify-between gap-3">
              <span className="opacity-70">{t("itemsValue")}</span>
              <span className="font-semibold">{rupees(o.subtotal)}</span>
            </p>
            {o.orderDiscount > 0 && (
              <p className="flex items-baseline justify-between gap-3">
                <span className="opacity-70">{t("discount")}</span>
                <span className="font-semibold">− {rupees(o.orderDiscount)}</span>
              </p>
            )}
            <p className="flex items-baseline justify-between gap-3">
              <span className="opacity-70">{t("gst")}</span>
              <span className="font-semibold">{rupees(o.gstAmount)}</span>
            </p>
            {/* the total is rounded to the rupee: what that added or took off */}
            {roundOffOf(o) !== 0 && (
              <p className="flex items-baseline justify-between gap-3">
                <span className="opacity-70">{t("roundOff")}</span>
                <span className="font-semibold">{roundOffOf(o) > 0 ? "+" : "−"} {rupees(Math.abs(roundOffOf(o)))}</span>
              </p>
            )}
            <p className="flex items-baseline justify-between gap-3 border-t border-chestnut/15 pt-2.5">
              <span className="font-semibold">{t("total")}</span>
              <span className="font-heading text-lg font-bold">{rupees(o.totalAmount)}</span>
            </p>
          </div>
        </section>
        )}

        {/* history, newest first: a cancel, each sale or purchase (its number, items and vehicle) and each edit (who, and
            when; what changed is in the Edits log below), then the order placed */}
        <section className={card}>
          <h2 className={eyebrow}>{t("history")}</h2>
          <ol className="flex flex-col">
            {events.map((e) => (
              <HistoryRow key={e.key} at={e.at} title={e.title} lines={e.lines} locale={locale} />
            ))}
            <HistoryRow
              at={created}
              title={t("ordered")}
              lines={[
                t("by", { name: titleCase(o.orderedByName) }),
                ...(o.expectedDeliveryDate
                  ? [
                      t("expected", {
                        day: dateThenDay(
                          new Date(`${o.expectedDeliveryDate}T12:00:00+05:30`),
                          locale,
                        ),
                      }),
                    ]
                  : []),
              ]}
              locale={locale}
              last
              // a sale order: Original, beside Ordered: the order as first placed (its edits undone), to see (its Download
              // prints it)
              action={
                kind === "sale" ? (
                  <Link
                    href={`/order/sale/${id}/document?original=1`}
                    title={t("downloadOriginal")}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-control border border-chestnut/40 px-2.5 py-1 text-xs font-semibold hover:bg-chestnut/[0.06]"
                  >
                    <Download className="size-3.5" aria-hidden />
                    {t("original")}
                  </Link>
                ) : null
              }
            />
          </ol>
        </section>

        {/* the edits, newest first, a card like History's: what each one changed */}
        <OrderEditLog
          className={card}
          edits={[...o.edits].sort((x, y) => new Date(y.at).getTime() - new Date(x.at).getTime())}
          particulars={particularsOf}
          sale={kind === "sale"}
        />
      </div>

      {/* Cancel order asks first */}
      <ConfirmDialog
        open={asking}
        title={t("cancelTitle")}
        body={t(kind === "sale" ? "cancelBodySale" : "cancelBody", { number: o.orderId })}
        confirmLabel={t("cancelOrder")}
        cancelLabel={t("keep")}
        busy={cancel.cancelling}
        onConfirm={() =>
          cancel.cancel().then(
            () => setAsking(false),
            (err: Error) => toast.error(err.message),
          )
        }
        onCancel={() => setAsking(false)}
      />
    </main>
  );
}

// one event in History: a dot on a line down to the next, what happened (and its details under it), and when
function HistoryRow({
  at,
  title,
  lines,
  locale,
  last = false,
  action = null,
}: {
  at: Date;
  title: string;
  lines: string[];
  locale: string;
  last?: boolean;
  // a button beside what happened (Ordered's Original)
  action?: ReactNode;
}) {
  return (
    <li className="relative grid grid-cols-[0.875rem_minmax(0,1fr)_auto] gap-2.5 py-2">
      {!last && (
        <span
          className="absolute bottom-[-0.5rem] left-[0.3125rem] top-6 w-0.5 bg-chestnut/15"
          aria-hidden
        />
      )}
      <span className="mt-1 size-3 rounded-full bg-chestnut" aria-hidden />
      <span className="flex min-w-0 flex-col">
        {/* what happened, and beside it its button (Ordered's Original) */}
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-sm font-semibold">{title}</span>
          {action}
        </span>
        {lines.map((line, i) => (
          <span key={i} className="text-xs opacity-70">
            {line}
          </span>
        ))}
      </span>
      <span className="flex flex-col text-right text-xs opacity-70">
        <span className="whitespace-nowrap">{dateThenDay(at, locale)}</span>
        <span>{timeOf(at, locale)}</span>
      </span>
    </li>
  );
}
