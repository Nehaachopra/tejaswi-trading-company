"use client";

import { ArrowRight, CircleAlert, CircleCheck } from "lucide-react";
import Link from "~/components/ui/app-link";
import { useTranslations } from "next-intl";

import { CopyButton } from "~/components/ui/copy-button";
import { Spinner } from "~/components/ui/icons/spinner";
import { PAGE } from "~/components/ui/page-styles";
import { useBankName } from "~/lib/bank-names";
import { rupees } from "~/lib/format";
import { useSavedDrawing } from "~/providers/saved";
import { useSuccessSound } from "~/components/ui/success-sound";

// /history/[id]/edit/done for a drawing, as an edited deposit's: Edit successful, its transaction ID with its copy
// button, its row as on a new one's success card (money: Drawn from: SBI ••1234 and the amount; goods: Items), and back
// to it in History
export function DrawingEditSuccess({ id }: { id: string }) {
  // a save went through: the success sound as the card opens
  useSuccessSound();
  const te = useTranslations("history.drawing.edit");
  const tce = useTranslations("history.contra.edit");
  const td = useTranslations("transactions.drawing");
  const tv = useTranslations("transactions.voucher");
  const tSale = useTranslations("transactions.sale");
  const bankName = useBankName();
  const read = useSavedDrawing(id, true);
  const d = read.saved;

  return (
    <main className={`${PAGE} pb-28`}>
      <h1 className="sr-only">{te("done")}</h1>

      {read.loading ? (
        <p className="mt-16 flex items-center justify-center gap-2 text-ivory/70">
          <Spinner /> {tce("loading")}
        </p>
      ) : read.loadFailed || !d ? (
        <p role="alert" className="mt-16 flex items-center justify-center gap-2">
          <CircleAlert className="size-4" aria-hidden /> {tce("loadFailed")}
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

          {/* its transaction ID, then its row as on a new one's success card, each in its box */}
          <p className="flex w-full max-w-lg items-center justify-between gap-4 rounded-control border border-chestnut/25 py-1.5 pl-4 pr-2 text-left">
            <span className="text-sm font-semibold">{tce("number")}</span>
            <span className="flex min-w-0 items-center gap-1">
              <span className="truncate font-heading text-xl font-bold">{d.assignedId}</span>
              <CopyButton value={d.assignedId} />
            </span>
          </p>
          <p className="tabular flex w-full max-w-lg items-baseline justify-between gap-4 rounded-control border border-chestnut/25 px-4 py-3 text-left">
            <span className="min-w-0 text-sm font-semibold">
              {d.kind === "money"
                ? td("drawnFrom", { place: d.bank ? `${bankName(d.bank.name)} ••${d.bank.last4}` : tv("cash") })
                : tSale("items")}
            </span>
            <span className="shrink-0 font-heading text-xl font-bold">
              {d.kind === "money" ? rupees(d.total) : new Set(d.lines.map((l) => l.productId)).size}
            </span>
          </p>

          {/* back to it in History */}
          <Link
            href={`/history/${id}`}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-control bg-chestnut px-5 text-sm font-semibold text-ivory transition-colors hover:bg-chestnut/90 sm:w-auto"
          >
            {te("view")} <ArrowRight className="size-5" strokeWidth={2.5} aria-hidden />
          </Link>
        </section>
      )}
    </main>
  );
}
