"use client";

import { Truck } from "lucide-react";
import { useTranslations } from "next-intl";

import { titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";

// who is dispatching a sale order now, under who it's for, on its tile and its page; nothing while nobody is. `short`
// (the tile): on one line, two names then how many more
export function DispatchingLine({
  names,
  short = false,
  className,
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
  return (
    <span className={cn("flex min-w-0 items-center gap-2 text-sm", className)}>
      <Truck className="size-4 shrink-0" aria-hidden />
      <span className="shrink-0 opacity-70">{t("dispatching")}</span>
      <span className={cn("min-w-0 font-semibold", short && "truncate")}>{text}</span>
      {more > 0 && <span className="shrink-0 font-semibold">{t("moreNames", { n: more })}</span>}
    </span>
  );
}
