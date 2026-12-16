"use client";

import { ArrowLeft, CircleAlert, CircleCheck, FileText, Plus } from "lucide-react";
import Link from "~/components/ui/app-link";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";

import { CopyButton } from "~/components/ui/copy-button";
import { PAGE } from "~/components/ui/page-styles";
import { Spinner } from "~/components/ui/icons/spinner";
import { rupees } from "~/lib/format";
import { cn } from "~/lib/utils";
import { WhatsAppIcon } from "~/components/ui/icons/whatsapp-icon";
import { useSaleInvoice, useSaleShareKey, useSavedSale } from "~/providers/sale";

import { NEW_TRANSACTION_HREF } from "../../shell/nav-items";
import { saleWhatsAppHref } from "./share-link";
import { useSuccessSound } from "~/components/ui/success-sound";

// /transaction/sale/[id], where a saved sale lands: as the purchase's success card, that it worked, its transaction ID
// with its copy button and the invoice beside it (under it on a phone), then the items and total in one box (no payment
// details), and the way to a new transaction (a stock count's sale: back to that count's day)
export function SaleSuccess({ id }: { id: string }) {
  // a save went through: the success sound as the card opens
  useSuccessSound();
  const t = useTranslations("transactions.sale.done");
  const ti = useTranslations("transactions.sale.invoice");
  const read = useSavedSale(id);
  // Share to customer: the invoice's own WhatsApp message and link, once its key is in, when the buyer's phone is kept
  const doc = useSaleInvoice(id);
  const link = useSaleShareKey(id);
  const shareHref =
    doc.invoice?.buyer.phone && doc.invoice.status === "active" && link.key
      ? saleWhatsAppHref(doc.invoice, link.key, (v) => ti("whatsAppMessage", v))
      : null;
  // ?countDay= (a sale for a stock count's shortage): the count's day, "YYYY-MM-DD"
  const countDay =
    useSearchParams()
      .get("countDay")
      ?.match(/^\d{4}-\d{2}-\d{2}$/)?.[0] ?? null;

  return (
    <main className={`${PAGE} pb-28`}>
      <h1 className="sr-only">{t("title")}</h1>

      {read.loading ? (
        <p className="mt-16 flex items-center justify-center gap-2 text-ivory/70">
          <Spinner /> {t("loading")}
        </p>
      ) : read.loadFailed || !read.sale ? (
        <p role="alert" className="mt-16 flex items-center justify-center gap-2">
          <CircleAlert className="size-4" aria-hidden /> {t("loadError")}
        </p>
      ) : (
        <section
          role="status"
          className="on-ivory flex flex-col items-center gap-6 rounded-control bg-ivory p-6 text-center text-chestnut sm:p-8"
        >
          {/* it worked */}
          <div className="flex flex-col items-center gap-3">
            <span className="success-check grid size-20 place-items-center rounded-full bg-success/15">
              <CircleCheck className="size-12 text-success" strokeWidth={2.25} aria-hidden />
            </span>
            <h2 className="font-heading text-2xl font-bold">{t("title")}</h2>
          </div>

          {/* its transaction ID in a box (label left, the ID and its copy button right), the invoice beside it (under it on a
              phone) */}
          <div className="flex w-full max-w-lg flex-col gap-3 sm:flex-row sm:items-stretch">
            <p className="flex min-w-0 flex-1 items-center justify-between gap-4 rounded-control border border-chestnut/25 py-1.5 pl-4 pr-2 text-left">
              <span className="text-sm font-semibold">{t("number")}</span>
              <span className="flex min-w-0 items-center gap-1">
                <span className="truncate font-heading text-xl font-bold">
                  {read.sale.assignedId}
                </span>
                <CopyButton value={read.sale.assignedId} />
              </span>
            </p>
            <Link
              href={`/transaction/sale/${id}/invoice`}
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-control border border-chestnut/50 px-4 text-sm font-semibold sm:w-auto"
            >
              <FileText className="size-4" aria-hidden /> {t("invoice")}
            </Link>
          </div>

          {/* the items and the total, a row each in one box */}
          <div className="tabular flex w-full max-w-lg flex-col rounded-control border border-chestnut/25 px-4 text-left">
            {[
              { key: "items", label: t("items"), value: read.sale.items.toLocaleString("en-IN") },
              { key: "total", label: t("total"), value: rupees(read.sale.total) },
            ].map((r, i) => (
              <p
                key={r.key}
                className={cn(
                  "flex items-baseline justify-between gap-4 py-3",
                  i > 0 && "border-t border-chestnut/15",
                )}
              >
                <span className="text-sm font-semibold">{r.label}</span>
                <span className="min-w-0 truncate font-heading text-xl font-bold">{r.value}</span>
              </p>
            ))}
          </div>

          {/* on to the next one (a count's sale back to that count's day), and Share to customer beside it (under it on a
              phone) */}
          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:justify-center">
            <Link
              href={countDay ? `/stock/count/${countDay}` : NEW_TRANSACTION_HREF}
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-control bg-chestnut px-5 text-sm font-semibold text-ivory transition-colors hover:bg-chestnut/90 sm:w-auto"
            >
              {countDay ? (
                <>
                  <ArrowLeft className="size-5" aria-hidden /> {t("backToCount")}
                </>
              ) : (
                <>
                  <Plus className="size-5" strokeWidth={2.5} aria-hidden /> {t("newTransaction")}
                </>
              )}
            </Link>
            {shareHref && (
              <a
                href={shareHref}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-11 w-full items-center justify-center gap-2 rounded-control border border-chestnut/50 px-5 text-sm font-semibold sm:w-auto"
              >
                <WhatsAppIcon className="size-4 shrink-0" /> {t("share")}
              </a>
            )}
          </div>
        </section>
      )}
    </main>
  );
}
