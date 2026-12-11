"use client";

import { ChevronRight } from "lucide-react";
import Link from "~/components/ui/app-link";
import { useTranslations } from "next-intl";

import { ICON_BUTTON } from "~/components/ui/page-styles";
import { cn } from "~/lib/utils";

// a ledger's tile on a ledger group page (a party, a bank account), as a ledger group's on Asset: an ivory card with its
// name (and Inactive) and details, then under a line its balance (and any post-dated part) on the left and the arrow
// that opens its ledger on the right (tapping the rest does nothing)
export function LedgerTile({
  label,
  title,
  active,
  inactiveLabel,
  details,
  amount,
  postDated,
  href,
}: {
  label: string;
  // the full name on hover
  title?: string;
  active: boolean;
  inactiveLabel: string;
  details: React.ReactNode;
  amount: React.ReactNode;
  postDated: string | null;
  href: string;
}) {
  const tb = useTranslations("accounts.overview.listBar");
  return (
    <li
      className={cn(
        "on-ivory flex min-w-0 flex-col gap-2.5 rounded-control bg-ivory p-3.5 text-chestnut",
        !active && "opacity-65",
      )}
    >
      {/* the name with Inactive, then the details */}
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 truncate text-base font-bold" title={title ?? label}>
            {label}
          </span>
          {!active && (
            <span className="shrink-0 rounded-control border border-current px-2 py-0.5 text-xs">{inactiveLabel}</span>
          )}
        </span>
        {details}
      </span>

      {/* under a line: the balance (and what post-dated entries add), then the arrow */}
      <span className="flex min-h-9 items-center justify-between gap-3 border-t border-chestnut/15 pt-2.5 text-sm">
        <span className="flex min-w-0 flex-col">
          <span className="flex items-baseline gap-2">
            <span className="opacity-70">{tb("combined")}</span>
            <span className="font-semibold">{amount}</span>
          </span>
          {postDated && <span className="text-xs opacity-70">{postDated}</span>}
        </span>
        <Link href={href} aria-label={tb("open", { name: label })} className={`${ICON_BUTTON} size-9 shrink-0`}>
          <ChevronRight className="size-5" aria-hidden />
        </Link>
      </span>
    </li>
  );
}
