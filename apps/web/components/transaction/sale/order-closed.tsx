"use client";

import { CircleX, FileText, Plus } from "lucide-react";

import Link from "~/components/ui/app-link";
import { PAGE } from "~/components/ui/page-styles";

import { NEW_TRANSACTION_HREF } from "../../shell/nav-items";
import { useSaleEntry } from "./state";

// in the form's place once the order a dispatch is on was completed or cancelled meanwhile: laid out as the success card,
// that it failed and why, then the order itself and a new transaction
export function OrderClosed() {
  const { t, order, askClosed } = useSaleEntry();
  if (!askClosed || !order) return null;
  return (
    <main className={`${PAGE} pb-28`}>
      <h1 className="sr-only">{t("changed.closed.title")}</h1>
      <section
        role="alert"
        className="on-ivory flex flex-col items-center gap-6 rounded-control bg-ivory p-6 text-center text-chestnut sm:p-8"
      >
        <div className="flex flex-col items-center gap-3">
          <span className="grid size-20 place-items-center rounded-full bg-danger/15">
            <CircleX className="size-12 text-danger" strokeWidth={2.25} aria-hidden />
          </span>
          <h2 className="font-heading text-2xl font-bold">{t("changed.closed.title")}</h2>
          <p className="font-semibold">{t("changed.closed.body", { status: askClosed })}</p>
        </div>
        <div className="flex w-full flex-col justify-center gap-3 sm:flex-row">
          <Link
            href={`/order/sale/${order.id}`}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-control border border-chestnut/50 px-5 text-sm font-semibold sm:w-auto"
          >
            <FileText className="size-4" aria-hidden /> {t("changed.closed.see")}
          </Link>
          <Link
            href={NEW_TRANSACTION_HREF}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-control bg-chestnut px-5 text-sm font-semibold text-ivory transition-colors hover:bg-chestnut/90 sm:w-auto"
          >
            <Plus className="size-5" strokeWidth={2.5} aria-hidden /> {t("done.newTransaction")}
          </Link>
        </div>
      </section>
    </main>
  );
}
