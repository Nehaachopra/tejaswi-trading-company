"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { ConfirmDialog } from "~/components/ui/confirm-dialog";
import { Spinner } from "~/components/ui/icons/spinner";
import { PAGE, QUIET_BUTTON } from "~/components/ui/page-styles";
import { toast } from "~/components/ui/toast";
import { useCountActions, useTakeCount } from "~/providers/stock-count";

import { countError } from "./count-error";
import { TakeGodownCard } from "./take-godown";

// /stock/count/take: counting today, in History's centred column: back to the calendar, today's progress (godowns
// counted of all), then every godown as the Stock page's card, opened to count; Cancel count under them, once begun
export function TakeCountBoard() {
  const t = useTranslations("stock.count.take");
  const tc = useTranslations("stock.count");
  const router = useRouter();
  const { take, loading, loadFailed } = useTakeCount();
  const { cancel, cancelling } = useCountActions();
  const [asking, setAsking] = useState(false);

  const total = take?.godowns.length ?? 0;
  const counted = take?.godowns.filter((g) => g.status === "submitted").length ?? 0;
  const share = total > 0 ? Math.round((counted / total) * 100) : 0;

  return (
    <main className={`${PAGE} pb-16`}>
      <h1 className="sr-only">{t("title")}</h1>
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-3">
        {/* back to the calendar */}
        <Link href="/stock/count" className="inline-flex min-h-11 w-fit items-center gap-2 text-sm text-ivory/80 hover:text-ivory">
          <ArrowLeft className="size-4" aria-hidden /> {tc("title")}
        </Link>

        {!take ? (
          <p className="flex justify-center py-12 text-ivory/70">{loadFailed ? tc("loadError") : loading ? <Spinner /> : null}</p>
        ) : (
          <>
            {/* today's count: how many godowns are counted, as a bar */}
            <section aria-label={tc("today")} className="on-ivory flex flex-col gap-2 rounded-control bg-ivory p-3.5 text-chestnut">
              <p className="flex justify-between text-sm">
                <span>{tc("today")}</span>
                <span className="tabular">{tc("progress", { counted, total })}</span>
              </p>
              <div role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={counted} className="h-2.5 overflow-hidden rounded-full bg-chestnut/[0.12]">
                <i className="block h-full rounded-full bg-chestnut" style={{ width: `${share}%` }} />
              </div>
            </section>

            {take.godowns.map((g) => (
              <TakeGodownCard key={g.godownId} godown={g} />
            ))}

            {/* Cancel count: asks first, then wipes today's count */}
            {take.status === "counting" && (
              <button type="button" onClick={() => setAsking(true)} className={QUIET_BUTTON}>
                {t("cancel")}
              </button>
            )}
          </>
        )}
      </div>

      <ConfirmDialog
        open={asking}
        title={t("cancelTitle")}
        body={<p>{t("cancelBody")}</p>}
        confirmLabel={t("wipe")}
        cancelLabel={t("keep")}
        busy={cancelling}
        onConfirm={() => {
          cancel().then(
            () => {
              setAsking(false);
              toast.success(t("cancelled"));
              router.push("/stock/count");
            },
            (err: unknown) => toast.error(t(`errors.${countError(err)}`)),
          );
        }}
        onCancel={() => setAsking(false)}
      />
    </main>
  );
}
