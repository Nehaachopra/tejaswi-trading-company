"use client";

import { useTranslations } from "next-intl";

import { PAGE } from "~/components/ui/page-styles";

// /good-to-know: a card per part of the app, each with how to use it, step by step, then its rules
export function GoodToKnow() {
  const t = useTranslations("goodToKnow");
  return (
    <main className={`${PAGE} pb-16`}>
      <h1 className="sr-only">{t("title")}</h1>
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-3">
        <GuideCard section="stockCount" />
      </div>
    </main>
  );
}

// one part of the app: its name, the steps (numbered), then the rules
function GuideCard({ section }: { section: "stockCount" }) {
  const t = useTranslations(`goodToKnow.${section}`);
  const steps = t.raw("steps") as string[];
  const rules = t.raw("rules") as string[];
  return (
    <section className="on-ivory flex flex-col gap-4 rounded-control bg-ivory p-4 text-chestnut sm:p-5">
      <h2 className="font-heading text-xl font-bold leading-7">{t("title")}</h2>

      {/* how to do it, in order */}
      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold opacity-70">{t("stepsTitle")}</h3>
        <ol className="flex flex-col gap-2">
          {steps.map((s, i) => (
            <li key={i} className="grid grid-cols-[1.75rem_minmax(0,1fr)] items-start gap-2 text-sm">
              <span className="tabular flex size-7 items-center justify-center rounded-full bg-chestnut text-xs font-semibold text-ivory">
                {i + 1}
              </span>
              <span className="pt-1">{s}</span>
            </li>
          ))}
        </ol>
      </div>

      {/* the rules, a row each */}
      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold opacity-70">{t("rulesTitle")}</h3>
        <ul className="overflow-clip rounded-control border border-chestnut/15">
          {rules.map((r, i) => (
            <li key={i} className="border-t border-chestnut/15 px-3 py-2.5 text-sm first:border-t-0">
              {r}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
