"use client";

import { ArrowLeft } from "lucide-react";
import Link from "~/components/ui/app-link";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { PAGE } from "~/components/ui/page-styles";
import { useTodayCount } from "~/providers/stock-count";

import { CountCalendar } from "./count-calendar";

// today in India, "YYYY-MM-DD"
const indiaToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

// /stock/count: back to Stock, then two cards, a phone's width, centred: the calendar (green matched, red a mismatch waiting), today's
// progress (godowns submitted of all) with Start count or Continue count; a coloured day opens its count's page
export function CountBoard() {
  const t = useTranslations("stock.count");
  const today = indiaToday();
  const [month, setMonth] = useState(today.slice(0, 7));
  const { today: count } = useTodayCount();
  const share = count && count.total > 0 ? Math.round((count.counted / count.total) * 100) : 0;

  return (
    <main className={`${PAGE} pb-16 flex flex-col gap-3 w-full`}>
      <h1 className="sr-only">{t("title")}</h1>
      {/* two cards, one under the other: the calendar, then today's progress with Start or Continue count */}
      <div className="mx-auto flex w-full max-w-[26.25rem] flex-col gap-3">
        {/* back to the Stock page */}
        <Link href="/stock" className="inline-flex min-h-11 w-fit items-center gap-2 text-sm text-ivory/80 hover:text-ivory">
          <ArrowLeft className="size-4" aria-hidden /> {t("backToStock")}
        </Link>
        <div className="on-ivory rounded-control bg-ivory p-3.5 text-chestnut">
          <CountCalendar month={month} today={today} onMonth={setMonth} />
        </div>

        {count && (
          <div className="on-ivory flex flex-col gap-4 rounded-control bg-ivory p-3.5 text-chestnut">
            {/* today's count: how many godowns are submitted, as a bar */}
            <section aria-label={t("today")} className="flex flex-col gap-2">
              <p className="flex justify-between text-sm">
                <span>{t("today")}</span>
                <span className="tabular">
                  {t("progress", { counted: count.counted, total: count.total })}
                </span>
              </p>
              <div
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={count.total}
                aria-valuenow={count.counted}
                className="h-2.5 overflow-hidden rounded-full bg-chestnut/[0.12]"
              >
                <i
                  className="block h-full rounded-full bg-chestnut"
                  style={{ width: `${share}%` }}
                />
              </div>
            </section>

            {/* Start count, or Continue count once today's has begun; none once it's done */}
            {count.status !== "done" && (
              <Link
                href="/stock/count/take"
                className="flex min-h-12 w-full items-center justify-center rounded-control bg-chestnut font-heading text-lg font-bold text-ivory"
              >
                {count.status === "counting" ? t("continue") : t("start")}
              </Link>
            )}
          </div>
        )}
      </div>

    </main>
  );
}
