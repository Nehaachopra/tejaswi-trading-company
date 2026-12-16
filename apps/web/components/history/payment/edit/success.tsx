"use client";

import { ArrowRight, CircleAlert, CircleCheck } from "lucide-react";
import Link from "~/components/ui/app-link";
import { useTranslations } from "next-intl";

import { CopyButton } from "~/components/ui/copy-button";
import { Spinner } from "~/components/ui/icons/spinner";
import { PAGE } from "~/components/ui/page-styles";
import { rupees, titleCase } from "~/lib/format";
import { useSavedPayment } from "~/providers/saved";
import { useSuccessSound } from "~/components/ui/success-sound";

// /history/[id]/edit/done for a payment, as an edited receipt's: Edit successful, its transaction ID with its copy
// button, what was paid in a box (named as on a new payment's success card), and back to the payment in History
export function PaymentEditSuccess({ id }: { id: string }) {
  // a save went through: the success sound as the card opens
  useSuccessSound();
  const te = useTranslations("history.payment.edit");
  const own = useTranslations("transactions.payment.success");
  // a loan given, an expense and a tax: named as on the payment's voucher
  const particulars = useTranslations("transactions.payment.voucher.particulars");
  const read = useSavedPayment(id, true);
  // the amount's row named as on a new payment's success card (a supplier: Paid, a loan repaid, its interest, a loan
  // given, an expense's head, which tax), its figure always what was handed over
  const paid = read.saved;
  const amountLabel = !paid
    ? ""
    : paid.paidFor === "supplier"
      ? own("supplierPaid")
      : paid.paidFor === "loanRepaid" || paid.paidFor === "interestPaid"
        ? own(paid.paidFor)
        : paid.paidFor === "loanGiven"
          ? particulars("loanPlain")
          : paid.paidFor === "expense"
            ? particulars("expensePaid", { head: titleCase(paid.paidToName) })
            : paid.paidFor === "taxPaid"
              ? particulars("taxPaid", { head: /[csi]?gst|tds|tcs/i.exec(paid.paidToName)?.[0]?.toUpperCase() ?? titleCase(paid.paidToName) })
              : te("amount");

  return (
    <main className={`${PAGE} pb-28`}>
      <h1 className="sr-only">{te("done")}</h1>

      {read.loading ? (
        <p className="mt-16 flex items-center justify-center gap-2 text-ivory/70">
          <Spinner /> {te("loading")}
        </p>
      ) : read.loadFailed || !read.saved ? (
        <p role="alert" className="mt-16 flex items-center justify-center gap-2">
          <CircleAlert className="size-4" aria-hidden /> {te("loadFailed")}
        </p>
      ) : (
        <section role="status" className="on-ivory flex flex-col items-center gap-6 rounded-control bg-ivory p-6 text-center text-chestnut sm:p-8">
          {/* it worked */}
          <div className="flex flex-col items-center gap-3">
            <span className="success-check grid size-20 place-items-center rounded-full bg-success/15">
              <CircleCheck className="size-12 text-success" strokeWidth={2.25} aria-hidden />
            </span>
            <h2 className="font-heading text-2xl font-bold">{te("done")}</h2>
          </div>

          {/* its transaction ID and the new amount, a row each in one box */}
          <div className="tabular flex w-full max-w-lg flex-col rounded-control border border-chestnut/25 px-4 text-left">
            <p className="flex items-center justify-between gap-4 py-1.5 pr-0">
              <span className="text-sm font-semibold">{te("number")}</span>
              <span className="flex min-w-0 items-center gap-1">
                <span className="truncate font-heading text-xl font-bold">{read.saved.assignedId}</span>
                <CopyButton value={read.saved.assignedId} />
              </span>
            </p>
            <p className="flex items-baseline justify-between gap-4 border-t border-chestnut/15 py-3">
              <span className="min-w-0 truncate text-sm font-semibold">{amountLabel}</span>
              <span className="shrink-0 font-heading text-xl font-bold">{rupees(read.saved.amount)}</span>
            </p>
          </div>

          {/* back to the payment */}
          <Link
            href={`/history/${id}`}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-control bg-chestnut px-5 text-sm font-semibold text-ivory transition-colors hover:bg-chestnut/90 sm:w-auto"
          >
            {te("viewPayment")} <ArrowRight className="size-5" strokeWidth={2.5} aria-hidden />
          </Link>
        </section>
      )}
    </main>
  );
}
