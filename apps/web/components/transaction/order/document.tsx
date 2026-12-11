"use client";

import { ArrowLeft, CircleAlert, Download, Flag, Mail, Phone } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";

import { Hint } from "~/components/ui/hint";
import { Spinner } from "~/components/ui/icons/spinner";
import { WhatsAppIcon } from "~/components/ui/icons/whatsapp-icon";
import { amountInWords } from "~/lib/amount-words";
import { packLabel, titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";

import { Breakup, DocHead, LAST_COL, Remarks } from "../done/document-parts";
import { band, cell, dated, Detail, money } from "../done/voucher";
import {
  type OrderDoc,
  type OrderKind,
  orderPath,
  sharedOrderPath,
  useOrderDoc,
  useOrderShareKey,
} from "./doc-data";

// a buttons' look on the chestnut page, as on the voucher
const pill =
  "on-ivory flex min-h-11 items-center justify-center gap-2 rounded-control bg-ivory px-3 text-sm font-semibold text-chestnut disabled:opacity-50 sm:px-4";

// WhatsApp opened on the supplier's or customer's chat (the phone given, else the one kept, else a contact to pick) with a
// message ready to send: the order number, the amount and the link that opens the order without a login
export function orderWhatsAppLink(
  d: OrderDoc,
  key: string,
  message: (values: Record<string, string>) => string,
  phone = d.to.phone,
) {
  const url = `${window.location.origin}${sharedOrderPath(d.kind, d.order.id)}?k=${encodeURIComponent(key)}`;
  const text = message({
    number: d.order.orderId,
    amount: d.order.totalAmount === null ? "" : money(d.order.totalAmount),
    company: d.company.name,
    url,
  });
  const to = phone ? `91${phone.replace(/\D/g, "").slice(-10)}` : "";
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
}

// a purchase or sale order, laid out like the payment voucher: our details and the order's, the supplier or customer
// (name, address and GSTIN; no phone) with the remarks beside
// it, each item's price before GST, GST %, GST, price after GST, quantity and total, a Total row, then the discount off
// that total, the amount, and the amount in words. It prints (or saves as a PDF) on its own. With a share key it's the
// other side's copy, opened from a link without a login: only the download, no way back into the app and nothing to share
export function OrderDocument({
  kind,
  id,
  shareKey,
  download = false,
  original = false,
  backTo,
}: {
  kind: OrderKind;
  id: string;
  shareKey?: string;
  // opened from the order page's Download order: the print (save as PDF) opens by itself once it has loaded
  download?: boolean;
  // a sale order as first placed (its edits undone): History's Download on Ordered
  original?: boolean;
  // where Back goes (the order's page, from its voucher); else the order's own page under transactions
  backTo?: string;
}) {
  const t = useTranslations("orders.doc");
  const to = useTranslations("orders");
  const shared = shareKey !== undefined;
  const read = useOrderDoc(kind, id, shareKey, original);
  const link = useOrderShareKey(kind, id, !shared);
  // (once only)
  const printed = useRef(false);
  const loaded = !!read.doc;
  useEffect(() => {
    if (!download || !loaded || printed.current) return;
    printed.current = true;
    const timer = setTimeout(() => window.print(), 300);
    return () => clearTimeout(timer);
  }, [download, loaded]);

  if (read.loading)
    return (
      <p className="mt-16 flex items-center justify-center gap-2 text-ivory/70">
        <Spinner /> {t("loading")}
      </p>
    );
  if (read.loadFailed)
    return (
      <p role="alert" className="mt-16 flex items-center justify-center gap-2">
        <CircleAlert className="size-4" aria-hidden /> {t("loadError")}
      </p>
    );

  const d = read.doc!;
  const { order: o, company: c, to: s } = d;
  const a = s.address;
  // each item, per pack: before GST, its GST and after GST; then the line's total (after GST × quantity). A sale order's
  // item with no price agreed: its figures blank (–)
  const rows = o.lines.map((l) => {
    const rate = l.rateBeforeGst;
    const gstPerPack = rate === null ? 0 : Math.round(rate * l.gstRate) / 100;
    return {
      key: l.productId ?? `${l.subCategoryId}|${l.packSize}|${l.packSizeCode}|${l.packCount}`,
      category: l.category,
      subCategory: l.subCategory,
      name: `${titleCase(l.title)} ${packLabel(l.packSize, l.packSizeCode, l.packCount)}`,
      before: rate,
      rate: l.gstRate,
      gst: rate === null ? null : gstPerPack,
      after: rate === null ? null : Math.round((rate + gstPerPack) * 100) / 100,
      quantity: l.quantity,
      total: rate === null ? null : Math.round((rate * l.quantity - l.discount + l.gstAmount) * 100) / 100,
    };
  });
  // a sale order lists only its items (Sl, Particulars with the category on top, Qty): no prices or amounts, which stay
  // on its screen
  const sale = kind === "sale";
  const cellMoney = (v: number | null) => (v === null ? "–" : money(v));
  const gstTotal = Math.round(o.lines.reduce((sum, l) => sum + l.gstAmount, 0) * 100) / 100;
  const quantity = o.lines.reduce((sum, l) => sum + l.quantity, 0);
  // the items with GST, before the order's discount; then what rounding the total to the rupee added (+) or took off (−)
  const withGst = Math.round(rows.reduce((sum, r) => sum + (r.total ?? 0), 0) * 100) / 100;
  const roundOff = Math.round(((o.totalAmount ?? 0) - (withGst - o.orderDiscount)) * 100) / 100;

  return (
    <main className="mx-auto max-w-4xl px-4 pb-28 pt-6 sm:px-6">
      <h1 className="sr-only">{t(kind === "sale" ? "titleSale" : "title")}</h1>

      {/* back to the order's page, sending it on WhatsApp, and the download; on a phone each button is full width,
          under the back link */}
      <div className="no-print mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        {shared ? (
          <span className="hidden sm:block" />
        ) : (
          <Link
            href={backTo ?? orderPath(kind, id)}
            className="flex min-h-11 items-center gap-1.5 text-sm font-medium"
          >
            <ArrowLeft className="size-4" aria-hidden /> {t("back")}
          </Link>
        )}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          {/* WhatsApp only when the supplier's phone is kept (it's asked on the saved-order page) */}
          {!shared && s.phone && (
            <button
              type="button"
              disabled={!link.key}
              onClick={() =>
                window.open(
                  orderWhatsAppLink(d, link.key!, (v) =>
                    // (a sale order's: no amount, only its number)
                    t(kind === "sale" ? "whatsAppMessageSaleItems" : "whatsAppMessage", v),
                  ),
                  "_blank",
                  "noopener",
                )
              }
              aria-label={t("whatsApp")}
              className={pill}
            >
              {/* "Share on", then the icon that says where */}
              <span className="whitespace-nowrap">{t("shareOn")}</span>
              <WhatsAppIcon className="size-4 shrink-0" />
            </button>
          )}
          {/* the download: the page printed as a PDF */}
          <button type="button" onClick={() => window.print()} className={pill}>
            <Download className="size-4" aria-hidden /> {t("download")}
          </button>
        </div>
      </div>

      {/* the order itself */}
      <article className="print-area on-ivory relative overflow-hidden rounded-control bg-ivory p-3 text-sm text-chestnut sm:p-5">
        <DocHead
          title={t(kind === "sale" ? "titleSale" : "title")}
          jurisdiction={t("jurisdiction", { place: c.jurisdiction })}
        />

        <div className="border border-chestnut/40">
          {/* our details, and the order's with the remarks under them */}
          <div className="grid sm:grid-cols-[1fr_1.5fr]">
            <div className="flex flex-col border-b border-chestnut/40 sm:border-r">
              <p className={band}>{c.name}</p>
              <div className={cn(cell, "flex flex-col gap-0.5")}>
                <span>{c.address}</span>
                <span className="flex items-center gap-1.5">
                  <Phone className="size-3.5" aria-hidden /> {c.phone}
                </span>
                <span className="flex items-center gap-1.5">
                  <Mail className="size-3.5" aria-hidden /> {c.email}
                </span>
                <span>
                  {t("state")}: {c.state} {t("code")}: {c.stateCode}
                </span>
                <span>GSTIN : {c.gstin}</span>
                <span>FSSAI No : {c.fssai}</span>
              </div>
            </div>
            <div className="flex min-w-0 flex-col border-b border-chestnut/40">
            <div className="grid grid-cols-[auto_1fr] content-start [&>*:nth-child(2n)]:border-r-0 sm:grid-cols-[auto_1fr_auto_1fr] sm:[&>*:nth-child(2n)]:border-r sm:[&>*:nth-child(4n)]:border-r-0">
              {/* the number; a cancelled order says so beside it, with the day it was cancelled (printed too) */}
              <Detail
                label={t("number")}
                value={
                  <span className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-bold">{o.orderId}</span>
                    {o.status === "cancelled" && (
                      <span className="font-bold uppercase text-danger">
                        {t("cancelledOn", { day: o.cancelledAt ? dated(o.cancelledAt) : "" })}
                      </span>
                    )}
                  </span>
                }
              />
              <Detail label={t("dated")} value={dated(`${o.orderDate}T12:00:00+05:30`)} />
              <Detail
                label={t("expected")}
                value={
                  o.expectedDeliveryDate ? dated(`${o.expectedDeliveryDate}T12:00:00+05:30`) : null
                }
              />
              <Detail label={t("orderedBy")} value={titleCase(o.orderedByName)} />
            </div>
            <Remarks label={t("remarks")} text={o.remarks} />
            </div>
          </div>

          {/* who it's to, the full width, by their full name */}
          <div className="flex min-w-0 flex-col border-b border-chestnut/40">
            <p className={cn(band, "break-words")}>
              {t("to")}: {titleCase(d.toName)}
            </p>
            <div className={cn(cell, "flex flex-col gap-0.5 break-words")}>
              {a && (
                <>
                  <span className="flex items-start gap-1.5">
                    <Flag className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                    {[a.line1, a.line2, a.landmark, `${a.city} - ${a.postalCode}`]
                      .filter(Boolean)
                      .map((part) => titleCase(part!))
                      .join(", ")}
                  </span>
                  <span>
                    {t("state")}: {a.state} {t("code")}: {a.stateCode}
                  </span>
                </>
              )}
              {a?.gstin && <span>GSTIN : {a.gstin}</span>}
            </div>
          </div>

          {/* the items: per pack before GST, GST %, GST and after GST; then quantity and the line's total. Sideways on a
              phone */}
          <div className="overflow-x-auto">
            <table className={cn("tabular w-full border-collapse", !sale && "min-w-[40rem]")}>
              <thead>
                <tr className="border-b border-chestnut/40 text-left">
                  <th className={cn(cell, "w-10 border-r font-semibold")}>{t("sl")}</th>
                  <th className={cn(cell, "border-r font-semibold")}>{t("particulars")}</th>
                  {sale ? (
                    <th className={cn(cell, LAST_COL, "w-24 text-right font-semibold")}>{t("qty")}</th>
                  ) : (
                    <>
                      <th className={cn(cell, "border-r text-right font-semibold")}>{t("beforeGst")}</th>
                      <th className={cn(cell, "border-r text-right font-semibold")}>{t("gstPercent")}</th>
                      <th className={cn(cell, "border-r text-right font-semibold")}>{t("gst")}</th>
                      <th className={cn(cell, "border-r text-right font-semibold")}>{t("afterGst")}</th>
                      <th className={cn(cell, "border-r text-right font-semibold")}>{t("qty")}</th>
                      <th className={cn(cell, LAST_COL, "text-right font-semibold")}>{t("total")}</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.key} className="align-top">
                    <td className={cn(cell, "border-r")}>{i + 1}</td>
                    {/* a sale order's: Category | Sub-category on top, then the brand (or sub-category) and pack size */}
                    <td className={cn(cell, "border-r")}>
                      {sale && r.category && (
                        <span className="block text-xs opacity-70">
                          {titleCase(r.category)}
                          {r.subCategory && ` | ${titleCase(r.subCategory)}`}
                        </span>
                      )}
                      {r.name}
                    </td>
                    {sale ? (
                      <td className={cn(cell, "text-right")}>{r.quantity}</td>
                    ) : (
                      <>
                        <td className={cn(cell, "border-r text-right")}>{cellMoney(r.before)}</td>
                        <td className={cn(cell, "border-r text-right")}>{r.rate}%</td>
                        <td className={cn(cell, "border-r text-right")}>{cellMoney(r.gst)}</td>
                        <td className={cn(cell, "border-r text-right")}>{cellMoney(r.after)}</td>
                        <td className={cn(cell, "border-r text-right")}>{r.quantity}</td>
                        <td className={cn(cell, "text-right")}>{cellMoney(r.total)}</td>
                      </>
                    )}
                  </tr>
                ))}
                {/* room below the lines, as on the voucher */}
                <tr aria-hidden>
                  {Array.from({ length: sale ? 2 : 7 }, (_, i) => (
                    <td key={i} className="h-14 border-r border-chestnut/40" />
                  ))}
                  <td />
                </tr>
                {/* the totals: all the GST, how many, and the total with GST (a sale order's: how many) */}
                <tr className="border-t border-chestnut/40 font-bold">
                  <td className={cn(cell, "border-r")} />
                  <td className={cn(cell, "border-r")}>{t("total")}</td>
                  {sale ? (
                    <td className={cn(cell, "text-right")}>{quantity}</td>
                  ) : (
                    <>
                      <td className={cn(cell, "border-r")} />
                      <td className={cn(cell, "border-r")} />
                      <td className={cn(cell, "border-r text-right")}>{money(gstTotal)}</td>
                      <td className={cn(cell, "border-r")} />
                      <td className={cn(cell, "border-r text-right")}>{quantity}</td>
                      <td className={cn(cell, "text-right")}>{money(withGst)}</td>
                    </>
                  )}
                </tr>
              </tbody>
            </table>
          </div>

          {/* the breakup at the right, its figures under the table's Total: Total and the discount off it (when there's
              one), then the amount in chestnut (none on a sale order) */}
          {!sale && o.totalAmount !== null && (
          <>
          <div className="grid border-t border-chestnut/40 sm:grid-cols-[1fr_auto]">
            <span aria-hidden className="hidden sm:block" />
            <Breakup
              rows={
                o.orderDiscount > 0 || roundOff !== 0
                  ? [
                      { key: "total", label: t("total"), value: `₹${money(withGst)}` },
                      ...(o.orderDiscount > 0 ? [{ key: "discount", label: t("lessDiscount"), value: `− ₹${money(o.orderDiscount)}` }] : []),
                      ...(roundOff !== 0 ? [{ key: "roundOff", label: t("roundOff"), value: `${roundOff > 0 ? "+" : "−"} ₹${money(Math.abs(roundOff))}` }] : []),
                    ]
                  : []
              }
              label={t("amount")}
              amount={`₹${money(o.totalAmount)}`}
            />
          </div>

          {/* the amount in words */}
          <div className="grid border-t border-chestnut/40 sm:grid-cols-[12rem_1fr]">
            <span className={cn(cell, "font-semibold sm:border-r")}>{t("inWords")}</span>
            <span className={cell}>{amountInWords(o.totalAmount)}</span>
          </div>
          </>
          )}
        </div>

        {/* computer generated, and the signatures */}
        <p className="pt-2 font-semibold">{t("computerGenerated")}</p>
        <div className="mt-12 flex items-end justify-between gap-6">
          <p>
            {t("orderedBy")}: {titleCase(o.orderedByName)}
          </p>
          <p className="font-semibold">{t("signatory")}</p>
        </div>
      </article>

      {/* our own copy of a sale order under transactions: the prices entered (they're not on the document) are kept, and
          fill in when it's sold. Its own ivory card under the document; not printed, not on the customer's copy, and
          not on the order's page document (opened with a way back there) */}
      {sale && !shared && !backTo && (
        <div className="no-print on-ivory mt-3 rounded-control bg-ivory p-3 sm:px-5">
          <Hint className="text-xs">{to("pricesSaved")}</Hint>
        </div>
      )}
    </main>
  );
}
