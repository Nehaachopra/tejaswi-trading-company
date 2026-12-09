"use client";

import { BookOpen, Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";

import { cn } from "~/lib/utils";

// tiles two to a row on large screens; on the ivory card a group's tiles sit on
export const TILE_GRID = "grid gap-3 lg:grid-cols-2";
export const GROUP_CARD = `on-ivory rounded-control bg-ivory p-3 text-chestnut ${TILE_GRID}`;

// a group's name, as Products' category: stuck under the filters while its tiles scroll (a chestnut edge on top and
// sides hides the card scrolling under it), with its + Add on the right
export function GroupHead({ name, add }: { name: string; add?: { label: string; onClick: () => void } }) {
  return (
    <div className="sticky top-[calc(4rem+var(--list-bar-h,6rem))] z-10 flex items-center justify-between gap-3 bg-chestnut py-2 shadow-[0_-2px_0_var(--color-chestnut),-2px_0_0_var(--color-chestnut),2px_0_0_var(--color-chestnut)]">
      <h2 className="min-w-0 truncate font-heading text-lg font-bold">{name}</h2>
      {add && (
        <button
          type="button"
          onClick={add.onClick}
          aria-haspopup="dialog"
          className="flex shrink-0 items-center gap-2 rounded-control border border-ivory/40 px-5 py-3 text-sm font-medium text-ivory transition-colors hover:border-ivory"
        >
          <Plus className="size-4" aria-hidden /> {add.label}
        </button>
      )}
    </div>
  );
}

// one tile: its name with any tags and Inactive and the lines under it (tapping it does nothing), then under a line, as
// an order's tile, Edit and See ledger
export function EntityTile({
  active,
  title,
  tags = [],
  inactiveLabel,
  onEdit,
  ledgerId,
  children,
}: {
  active: boolean;
  title: string;
  tags?: string[];
  inactiveLabel: string;
  onEdit: () => void;
  // its ledger, which See ledger opens (none: no See ledger)
  ledgerId?: string | null;
  // the lines under the name
  children?: React.ReactNode;
}) {
  const t = useTranslations("parties");
  return (
    <li
      className={cn(
        "flex flex-col gap-2.5 rounded-control border p-3 pl-4",
        active ? "border-chestnut/20" : "border-dashed border-chestnut/50 opacity-70",
      )}
    >
      <div className="min-w-0">
        <span className="flex items-center gap-2">
          <span className="truncate font-heading text-xl font-bold leading-7" title={title}>
            {title}
          </span>
          {tags.map((tag) => (
            <span key={tag} className="shrink-0 rounded-control border border-current/40 px-2 py-0.5 text-xs">
              {tag}
            </span>
          ))}
          {!active && (
            <span className="shrink-0 rounded-control border border-current px-2 py-0.5 text-xs">{inactiveLabel}</span>
          )}
        </span>
        {children}
      </div>

      {/* under a line: Edit, then See ledger */}
      <div className="flex items-center justify-end gap-2 border-t border-chestnut/15 pt-2.5">
        <button type="button" onClick={onEdit} className={TILE_BUTTON}>
          <Pencil className="size-3.5 shrink-0" aria-hidden /> {t("tileEdit")}
        </button>
        {ledgerId && (
          <Link href={`/account/ledgers/${ledgerId}`} className={TILE_BUTTON}>
            <BookOpen className="size-3.5 shrink-0" aria-hidden /> {t("seeLedger")}
          </Link>
        )}
      </div>
    </li>
  );
}

// a tile's button: outlined, as an order tile's Record dispatch is shaped
const TILE_BUTTON =
  "flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-control border border-chestnut/50 px-3 text-xs font-semibold text-chestnut transition-colors hover:border-chestnut";

// the small lines under a tile's name (phone, town, branch…), each with its icon
export function TileLines({ children }: { children: React.ReactNode }) {
  return <span className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-xs opacity-70">{children}</span>;
}
