"use client";

import { ChevronRight } from "lucide-react";
import Link from "~/components/ui/app-link";
import { useTranslations } from "next-intl";

import { ICON_BUTTON } from "~/components/ui/page-styles";

// a ledger group's tile, as a sale order's: an ivory card, the group's name, then under a line how many accounts it
// holds and, on the right, the arrow that opens its list (tapping the rest does nothing)
export function GroupTile({
  name,
  accounts,
  href,
}: {
  name: string;
  accounts: number;
  // its page; none yet: no arrow
  href?: string;
}) {
  const t = useTranslations("accounts.overview.listBar");
  return (
    <li className="on-ivory flex min-w-0 flex-col gap-2.5 rounded-control bg-ivory p-3.5 text-chestnut">
      {/* the name alone */}
      <span className="min-w-0 truncate text-base font-bold" title={name}>
        {name}
      </span>
      {/* under a line: how many accounts, then the arrow */}
      <span className="flex min-h-9 items-center justify-between gap-3 border-t border-chestnut/15 pt-2.5 text-sm">
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1">
          <span className="flex items-baseline gap-2">
            <span className="opacity-70">{t("accounts")}</span>
            <span className="tabular font-semibold">{accounts}</span>
          </span>
        </span>
        {href && (
          <Link href={href} aria-label={t("open", { name })} className={`${ICON_BUTTON} size-9`}>
            <ChevronRight className="size-5" aria-hidden />
          </Link>
        )}
      </span>
    </li>
  );
}
