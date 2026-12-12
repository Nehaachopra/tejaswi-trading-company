"use client";

import {
  ArrowLeft,
  Ban,
  Calendar,
  Check,
  ChevronDown,
  CircleAlert,
  Download,
  Hash,
  MapPin,
  Pencil,
  Phone,
  Truck,
  UserRound,
} from "lucide-react";
import Link from "~/components/ui/app-link";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { ConfirmDialog } from "~/components/ui/confirm-dialog";
import { CopyButton } from "~/components/ui/copy-button";
import { PAGE } from "~/components/ui/page-styles";
import { Spinner } from "~/components/ui/icons/spinner";
import { toast } from "~/components/ui/toast";
import { packLabel, titleCase } from "~/lib/format";
import { GlowDot, PENDING_TONE } from "~/components/ui/glow-dot";
import { FilterPick, ListBar } from "~/components/ui/list-bar";
import { Reveal } from "~/components/ui/reveal";
import { cn } from "~/lib/utils";
import { useDispatching } from "~/providers/dispatching";
import { useCancelOrder, useOrderProducts } from "~/providers/orders";

import { type Pack, type ProductGroup, productTitle } from "../product/products/product-tile";
import { DispatchingLine } from "./dispatching-line";
import { OrderItemCard } from "./order-item-card";
import { type OrderKind, useOrderDoc } from "../transaction/order/doc-data";
import { useLocalLetters } from "~/lib/use-local-letters";
import { EditChanges, type Particulars } from "./order-edit-log";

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
// the history, newest first (each sale or purchase, each edit, the order placed with Original beside it, a cancel), and
// the Edits log; Edit and Cancel order for the admin while it's pending. No amount (each dispatch is its own sale, each
// arrival its own purchase)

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
  const dispatching = useDispatching(kind === "sale");
  // the items' filters, as the Products page's: a category, then one of its sub-categories
  const tp = useTranslations("products.items");
  const [categoryPick, setCategoryPick] = useState<string | null>(null);
  const [subPick, setSubPick] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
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
    // an open row (no brand): a card of its own, by its sub-category (by name, as one not stocked yet has no id)
    const group = l.productId ? (packs.get(l.productId)?.group ?? null) : null;
    const key =
      group?.key ??
      l.productId ??
      `open:${l.category}|${l.subCategory}|${l.packSize}|${l.packSizeCode}|${l.packCount}`;
    const it = byProduct.get(key) ?? { key, group, lines: [] };
    it.lines.push(l);
    byProduct.set(key, it);
  }
  const items = [...byProduct.values()];
  // each item's category and sub-category (as named on its rows), for the filters and the category sections
  const catOf = (it: (typeof items)[number]) => it.lines[0]!.category.toLowerCase();
  const subOf = (it: (typeof items)[number]) => it.lines[0]!.subCategory.toLowerCase();
  const categoriesOn = [
    ...new Map(items.map((it) => [catOf(it), titleCase(it.lines[0]!.category)])).entries(),
  ];
  const subsOn = [
    ...new Map(
      items
        .filter((it) => catOf(it) === categoryPick)
        .map((it) => [subOf(it), titleCase(it.lines[0]!.subCategory)]),
    ).entries(),
  ];
  // the items the filters and search leave, in the order first ordered. The search: every word typed must appear in the
  // brand and name, category, sub-category or a pack size ("5 ltr"), as the Products page's
  const words = typed.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const textOf = (it: (typeof items)[number]) =>
    it.lines
      .flatMap((l) => [
        l.title,
        l.category,
        l.subCategory,
        packLabel(l.packSize, l.packSizeCode, l.packCount),
      ])
      .join(" ")
      .toLowerCase();
  const shownItems = items.filter(
    (it) =>
      (!categoryPick || catOf(it) === categoryPick) &&
      (!subPick || subOf(it) === subPick) &&
      words.every((w) => textOf(it).includes(w)),
  );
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
  const particularsOf = (c: (typeof o.edits)[number]["changes"][number]): Particulars => {
    const both = (category: string, sub: string) =>
      category ? `${titleCase(category)}${sub ? ` | ${titleCase(sub)}` : ""}` : null;
    if (c.productId) {
      const line = o.lines.find((l) => l.productId === c.productId);
      if (line)
        return {
          top: both(line.category, line.subCategory),
          name: `${titleCase(line.title)} ${packLabel(line.packSize, line.packSizeCode, line.packCount)}`,
          gst: line.gstRate,
        };
      // (its row gone: the product as it is now, listed or deleted)
      if (c.item)
        return {
          top: both(c.item.category, c.item.subCategory),
          name: `${titleCase(c.item.title)} ${packLabel(c.item.packSize, c.item.packSizeCode, c.item.packCount)}`,
          gst: c.item.gstRate,
        };
      const found = packs.get(c.productId);
      return found
        ? {
            top: both(found.group.categoryName, found.group.subCategoryName),
            name: itemName(c.productId),
            gst: found.pack.gstPercent ?? null,
          }
        : { top: null, name: "—", gst: null };
    }
    const named = (c.itemName ?? "").toLowerCase();
    const line = o.lines.find(
      (l) => !l.productId && l.subCategory && named.startsWith(l.subCategory.toLowerCase()),
    );
    return {
      top: line ? both(line.category, line.subCategory) : null,
      name: c.itemName ? titleCase(c.itemName) : "—",
      gst: line?.gstRate ?? null,
    };
  };
  // a stage's row under who: label left, value right
  const fact = (label: string, value: ReactNode) => ({ label, value });
  // what an edit changed that History shows (no discount: orders have none now)
  const shownChanges = (e: (typeof o.edits)[number]) => ({
    ...e,
    changes: e.changes.filter((c) => c.field !== "discount"),
  });
  // History's stages after the order was placed, newest first: a cancel, each sale or purchase (Dispatched / Received,
  // its transaction ID linked to its History folded under it), each edit (what it changed folded under it)
  type Stage = {
    key: string;
    at: Date;
    title: string;
    by: string | null;
    facts: { label: string; value: ReactNode }[];
    details?: ReactNode;
  };
  const events: Stage[] = [
    ...(o.cancelledAt
      ? [
          {
            key: "cancel",
            at: new Date(o.cancelledAt),
            title: t("cancelled"),
            by: o.cancelledByName,
            facts: [],
          },
        ]
      : []),
    ...o.deliveries.map((d) => ({
      key: d.transactionId,
      at: new Date(d.dateTime),
      title: t(kind === "sale" ? "dispatched" : "received"),
      by: d.byName,
      facts: [],
      // (its transaction ID, linked to its History, folded under it as an edit's changes are)
      details: (
        <dl className="tabular mt-1.5 flex flex-col border-t border-chestnut/15 text-sm">
          <div className="flex items-baseline justify-between gap-3 py-2">
            <dt className="min-w-0 opacity-70">{t("transactionId")}</dt>
            <dd className="min-w-0 text-right">
              <Link
                href={`/history/${d.transactionId}`}
                className="font-semibold underline underline-offset-2"
              >
                {d.assignedId}
              </Link>
            </dd>
          </div>
        </dl>
      ),
    })),
    ...o.edits.map((e) => {
      const shown = shownChanges(e);
      return {
        key: e.editId,
        at: new Date(e.at),
        title: t("edited"),
        by: e.byName,
        facts: [],
        details:
          shown.changes.length > 0 ? (
            <EditChanges edit={shown} particulars={particularsOf} sale={kind === "sale"} />
          ) : undefined,
      };
    }),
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
              <span className="flex gap-1 items-center">
                <Hash className="size-3.5" aria-hidden />
                {o.orderId}
              </span>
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
            {/* who is dispatching it now, as far below as who it's with is below the date */}
            {o.status === "pending" && (
              <DispatchingLine names={dispatching.namesOf(id)} className="mt-3" />
            )}
          </div>

          <span className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:flex-nowrap mt-3">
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
                        
                        "border border-chestnut/40 hover:bg-chestnut/[0.06]",
                      )}
                    >
                      <Pencil className="size-4 shrink-0" aria-hidden />
                      <span className="">{t("editOrder")}</span>
                    </Link>
                    {/* Cancel order, asked first */}
                    <button
                      type="button"
                      onClick={() => setAsking(true)}
                      aria-label={t("cancelOrder")}
                      title={t("cancelOrder")}
                      className={cn(
                        action,
                        
                        "border border-danger text-danger hover:bg-danger/[0.06]",
                      )}
                    >
                      <Ban className="size-4 shrink-0" aria-hidden />
                      <span className="">{t("cancelOrder")}</span>
                    </button>
                  </>
                )}
              </>
            )}
            {/* Download order, whatever its status (a cancelled order's document says it was cancelled): its document,
                which opens the print (save as PDF) by itself */}
            <Link
              href={`/order/${kind}/${id}/document?download=1`}
              aria-label={t("downloadOrder")}
              title={t("downloadOrder")}
              className={cn(
                action,
                
                "border border-chestnut/40 hover:bg-chestnut/[0.06]",
              )}
            >
              <Download className="size-4 shrink-0" aria-hidden />
              <span className="">{t("downloadOrder")}</span>
            </Link>
          </span>
        </div>
      </section>

      {/* the items, as the Products page lists products: the bar (how many items the order has, the filters: category,
          then its sub-category; the search) on top, then a single ivory card of the cards, as many to a row as fit (two
          on a phone). None once cancelled */}
      {o.status !== "cancelled" && (
        <section aria-label={t("items")} className="flex flex-col gap-3">
          <ListBar
            count={items.length}
            countLabel={t("itemCount", { count: items.length })}
            filters={
              <>
                <FilterPick
                  label={tp("category")}
                  allLabel={tp("allCategories")}
                  value={categoryPick}
                  options={categoriesOn.map(([key, label]) => ({ key, label }))}
                  onPick={(key) => {
                    setCategoryPick(key);
                    setSubPick(null);
                  }}
                />
                {/* its sub-categories, once a category with more than one is picked */}
                {subsOn.length > 1 && (
                  <FilterPick
                    label={tp("subCategory")}
                    allLabel={tp("allSubCategories")}
                    value={subPick}
                    options={subsOn.map(([key, label]) => ({ key, label }))}
                    onPick={setSubPick}
                  />
                )}
              </>
            }
            search={{ label: t("searchItems"), value: typed, onChange: setTyped, maxLength: 100 }}
          />
          {shownItems.length === 0 ? (
            <p className="my-8 text-center text-ivory/70">
              {typed.trim() ? t("noItemSearch", { search: typed.trim() }) : t("noItemMatch")}
            </p>
          ) : (
            <ul className="on-ivory grid grid-cols-2 gap-3 rounded-control sm:grid-cols-3 lg:grid-cols-5">
              {shownItems.map((it) => (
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
          )}
        </section>
      )}

      <div className="grid items-start gap-3 lg:grid-cols-3">
        {/* history, newest first: each stage one word (Cancelled, Dispatched / Received, Edited, Ordered) with who did it
            under it, and its day and time on the right */}
        <section className={card}>
          <h2 className={eyebrow}>{t("history")}</h2>
          <ol className="flex flex-col">
            {events.map((e) => (
              <HistoryRow
                key={e.key}
                at={e.at}
                title={e.title}
                by={e.by}
                facts={e.facts}
                details={e.details}
                locale={locale}
              />
            ))}
            <HistoryRow
              at={created}
              title={t("ordered")}
              by={o.orderedByName}
              facts={
                o.expectedDeliveryDate
                  ? [
                      fact(
                        t("expectedDelivery"),
                        dateThenDay(new Date(`${o.expectedDeliveryDate}T12:00:00+05:30`), locale),
                      ),
                    ]
                  : []
              }
              locale={locale}
              last
              // Original, beside Ordered: the order as first placed (its edits undone), to see (its Download prints it)
              action={
                <Link
                  href={`/order/${kind}/${id}/document?original=1`}
                  title={t("downloadOriginal")}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-control border border-chestnut/40 px-2.5 py-1 text-xs font-semibold hover:bg-chestnut/[0.06]"
                >
                  <Download className="size-3.5" aria-hidden />
                  {t("original")}
                </Link>
              }
            />
          </ol>
        </section>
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
  by,
  facts,
  locale,
  last = false,
  action = null,
  details = null,
}: {
  at: Date;
  // one word: Ordered, Edited, Dispatched, Received, Cancelled
  title: string;
  // who did it (none: not known, a cancel from before it was kept)
  by: string | null;
  // rows under who: label left, value right (Transaction ID, Expected delivery)
  facts: { label: string; value: ReactNode }[];
  locale: string;
  last?: boolean;
  // a button beside the word (Ordered's Original)
  action?: ReactNode;
  // what it changed (an edit's), folded under it until its word is tapped
  details?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <li className="relative grid grid-cols-[0.875rem_minmax(0,1fr)_auto] gap-x-2.5 py-2">
      {!last && (
        <span
          className="absolute bottom-[-0.5rem] left-[0.3125rem] top-6 w-0.5 bg-chestnut/15"
          aria-hidden
        />
      )}
      <span className="mt-1 size-3 rounded-full bg-chestnut" aria-hidden />
      <span className="flex min-w-0 flex-col gap-1">
        {/* the word (an edit's with an arrow that unfolds what it changed), and beside it its button */}
        {details ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="flex min-h-6 items-center gap-1.5 text-left text-sm font-semibold"
          >
            {title}
            <ChevronDown
              className={cn("size-4 shrink-0 transition-transform", open && "rotate-180")}
              aria-hidden
            />
          </button>
        ) : (
          <span className="flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-sm font-semibold">{title}</span>
            {action}
          </span>
        )}
        {/* who did it */}
        {by && (
          <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-chestnut/80">
            <UserRound className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">{titleCase(by)}</span>
          </span>
        )}
        {facts.length > 0 && (
          <dl className="flex flex-col gap-1 text-xs">
            {facts.map((f) => (
              <div key={f.label} className="flex items-baseline justify-between gap-3">
                <dt className="min-w-0 opacity-70">{f.label}</dt>
                <dd className="tabular min-w-0 text-right">{f.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {details && (
          <Reveal show={open} gap="0px">
            {details}
          </Reveal>
        )}
      </span>
      {/* the day and time, on the right */}
      <span className="flex flex-col text-right text-xs opacity-70">
        <span className="whitespace-nowrap">{dateThenDay(at, locale)}</span>
        <span>{timeOf(at, locale)}</span>
      </span>
    </li>
  );
}
