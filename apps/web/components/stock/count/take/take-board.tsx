"use client";

import { ArrowLeft, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { ConfirmDialog } from "~/components/ui/confirm-dialog";
import { FilterPickRow, ListBar } from "~/components/ui/list-bar";
import { Spinner } from "~/components/ui/icons/spinner";
import { PAGE } from "~/components/ui/page-styles";
import { toast } from "~/components/ui/toast";
import { useCountActions, useTakeCount } from "~/providers/stock-count";

import { countError } from "./count-error";
import { TakeGodownCard } from "./take-godown";

type Status = "not_started" | "counting" | "submitted";

// /stock/count/take: counting today, in History's centred column: back to the calendar, today's progress (godowns
// counted of all) with Reset count under it once begun, then the count, Filter and search bar, then a tile per godown as on the Stock page, each opening its
// own counting page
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

  // the filters (its count status, godown or office) and the search of the godowns' names
  const tb = useTranslations("stock.count.take.bar");
  const [status, setStatus] = useState<Status | null>(null);
  const [place, setPlace] = useState<"godown" | "office" | null>(null);
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const shown = (take?.godowns ?? []).filter(
    (g) =>
      (status === null || g.status === status) &&
      (place === null || g.type === place) &&
      (query === "" || g.godownName.toLowerCase().includes(query)),
  );

  return (
    <main className={`${PAGE} pb-16`}>
      <h1 className="sr-only">{t("title")}</h1>
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-3">
        {/* back to the calendar */}
        <Link
          href="/stock/count"
          className="inline-flex min-h-11 w-fit items-center gap-2 text-sm text-ivory/80 hover:text-ivory"
        >
          <ArrowLeft className="size-4" aria-hidden /> {tc("title")}
        </Link>

        {!take ? (
          <p className="flex justify-center py-12 text-ivory/70">
            {loadFailed ? tc("loadError") : loading ? <Spinner /> : null}
          </p>
        ) : (
          <>
            {/* today's progress (godowns counted, as a bar) on top; Reset count its last row once begun and until a
                godown is submitted: asks first, then wipes today's count */}
            <section
              aria-label={tc("today")}
              className="on-ivory overflow-hidden rounded-control bg-ivory text-chestnut"
            >
              <div className="flex flex-col gap-2 p-3.5">
                <p className="flex justify-between text-sm">
                  <span>{tc("today")}</span>
                  <span className="tabular">{tc("progress", { counted, total })}</span>
                </p>
                <div
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={total}
                  aria-valuenow={counted}
                  className="h-2.5 overflow-hidden rounded-full bg-chestnut/[0.12]"
                >
                  <i
                    className="block h-full rounded-full bg-chestnut"
                    style={{ width: `${share}%` }}
                  />
                </div>
              </div>
              {take.status === "counting" && counted === 0 && (
                <div className="border-t border-chestnut/15 p-3.5">
                  <button
                    type="button"
                    onClick={() => setAsking(true)}
                    className="flex min-h-11 w-full items-center justify-center gap-2 rounded-control border border-chestnut/50 px-4 text-sm font-medium hover:border-chestnut sm:w-auto"
                  >
                    <RotateCcw className="size-4" aria-hidden />
                    {t("cancel")}
                  </button>
                </div>
              )}
            </section>

            {/* how many godowns are listed, then Filter (count status, godown or office, in a popup) and the search */}
            <ListBar
              count={shown.length}
              countLabel={tb("countLabel", { count: shown.length })}
              setCount={(status ? 1 : 0) + (place ? 1 : 0)}
              onClear={() => {
                setStatus(null);
                setPlace(null);
              }}
              showLabel={tb("showCount", { count: shown.length })}
              filters={
                <>
                  <FilterPickRow
                    label={tb("status")}
                    allLabel={tb("allStatus")}
                    value={status}
                    options={[
                      { key: "not_started" as const, label: tb("notStarted") },
                      { key: "counting" as const, label: t("statusCounting") },
                      { key: "submitted" as const, label: t("statusCounted") },
                    ]}
                    onPick={setStatus}
                  />
                  <FilterPickRow
                    label={tb("place")}
                    allLabel={tb("allPlaces")}
                    value={place}
                    options={[
                      { key: "godown" as const, label: tb("godown") },
                      { key: "office" as const, label: tb("office") },
                    ]}
                    onPick={setPlace}
                  />
                </>
              }
              search={{ label: tb("search"), value: search, onChange: setSearch }}
            />

            {/* a tile per godown, as the Stock page's godown tiles */}
            {shown.length === 0 ? (
              <p className="mt-12 text-center text-ivory/70">{tb("noMatch")}</p>
            ) : (
              <ul className="mt-1 grid w-full gap-3 sm:grid-cols-2">
                {shown.map((g) => (
                  <TakeGodownCard key={g.godownId} godown={g} />
                ))}
              </ul>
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
