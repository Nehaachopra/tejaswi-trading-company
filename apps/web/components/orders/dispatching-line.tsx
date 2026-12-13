"use client";

import { Truck } from "lucide-react";
import { useTranslations } from "next-intl";

import { titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";

// who is dispatching a sale order now; nothing while nobody is. On its page: one line under who it's for. `short` (the
// tile): at the right end of who it's for, "Dispatching" beside their name and, under it, two names then how many more
export function DispatchingLine({
  names,
  short = false,
}: {
  names: string[];
  short?: boolean;
  className?: string;
}) {
  const t = useTranslations("orders.list");
  if (names.length === 0) return null;
  const said = short ? names.slice(0, 2) : names;
  const more = names.length - said.length;
  const text = said.map(titleCase).join(", ");
  if (short)
    return (
      // never shrunk or cut: the party's name gives way, and long names go on to the next line
      <span className="flex max-w-[60%] shrink-0 flex-col items-end gap-0.5 text-xs">
        {/* as tall as the party's name beside it, so the names line up with the phone and town */}
        <span className="flex h-6 items-center gap-1.5 whitespace-nowrap font-semibold">
          <Truck className="size-4 shrink-0" aria-hidden />
          {t("dispatching")}
        </span>
        <span className="text-right leading-normal opacity-70">
          {text}
          {more > 0 && <span className="whitespace-nowrap"> {t("moreNames", { n: more })}</span>}
        </span>
      </span>
    );
  return (
    <span className="flex gap-1 text-xs font-semibold text-chestnut/60">
      <Truck className="size-4 text-chestnut"  aria-hidden />
      <span className={cn("truncate")}>{text}</span>
      {more > 0 && <span className="shrink-0">{t("moreNames", { n: more })}</span>}
    </span>
    // <span className={cn("flex min-w-0 items-center gap-2 text-sm", className)}>
    //   <Truck className="size-4 shrink-0" aria-hidden />
    //   <span className="shrink-0 opacity-70">{t("dispatching")}</span>
    //   <span className={cn("min-w-0 font-semibold", short && "truncate")}>{text}</span>
    //   {more > 0 && <span className="shrink-0 font-semibold">{t("moreNames", { n: more })}</span>}
    // </span>
  );
}
