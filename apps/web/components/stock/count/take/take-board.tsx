"use client";

import { ArrowLeft, RotateCcw } from "lucide-react";
import { useNavigate } from "~/lib/use-navigate";
import Link from "~/components/ui/app-link";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { ConfirmDialog } from "~/components/ui/confirm-dialog";
import { FilterPick, ListBar } from "~/components/ui/list-bar";
import { Spinner } from "~/components/ui/icons/spinner";
import { PageHead } from "~/components/ui/page-head";
import { PAGE, QUIET_ON_IVORY } from "~/components/ui/page-styles";
import { toast } from "~/components/ui/toast";
import { useCountActions, useTakeCount } from "~/providers/stock-count";

import { countError } from "./count-error";
import { CountInsights } from "./count-insights";
import { TakeGodownCard } from "./take-godown";

type Status = "not_started" | "counting" | "submitted";

// /stock/count/take: counting today, full width as Stock: back to the calendar, the head (Today's count,
// Reset count once begun, then a pie of godowns counted and not counted), then the count, Filter and search bar, then a tile per godown as on the Stock page, each opening its
// own counting page
export function TakeCountBoard() {
  const t = useTranslations("stock.count.take");
  const tc = useTranslations("stock.count");
  // (the popup stays, busy, until the count page is on screen)
  const router = useNavigate();
  const { take, loading, loadFailed } = useTakeCount();
  const { cancel, cancelling } = useCountActions();
  const [asking, setAsking] = useState(false);

  const total = take?.godowns.length ?? 0;
  const counted = take?.godowns.filter((g) => g.status === "submitted").length ?? 0;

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
      <div className="flex w-full flex-col gap-3">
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
            {/* the head on an ivory card, as Stock's: Today's count, the insights pie (godowns counted, not counted) on the left,
                Reset count on the right once begun and until a godown is submitted (asks first, then wipes today's count) */}
            <PageHead
              name={tc("today")}
              insights={<CountInsights counted={counted} total={total} emptyText={tc("progress", { counted, total })} />}
              actions={
                take.status === "counting" &&
                counted === 0 && (
                  <button type="button" onClick={() => setAsking(true)} className={QUIET_ON_IVORY}>
                    <RotateCcw className="size-4" aria-hidden />
                    {t("cancel")}
                  </button>
                )
              }
            />

            {/* how many godowns are listed, then Filter (count status, godown or office, in a popup) and the search */}
            <ListBar
              count={shown.length}
              countLabel={tb("countLabel", { count: shown.length })}
              filters={
                <>
                  <FilterPick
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
                  <FilterPick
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
              <ul className="mt-1 grid w-full gap-3 sm:grid-cols-3">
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
        busy={cancelling || router.navigating}
        onConfirm={() => {
          cancel().then(
            () => {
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
