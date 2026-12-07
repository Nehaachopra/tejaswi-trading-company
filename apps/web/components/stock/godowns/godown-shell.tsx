"use client";

import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { cn } from "~/lib/utils";

// a tag beside the godown's name (Main, Office, Being counted, Inactive)
export const GODOWN_TAG =
  "shrink-0 rounded-control border border-current px-2 py-0.5 text-xs font-semibold";

// one godown's card, as the Stock page and a stock count's day both show it: a header in two rows (the name and its
// tags with the arrow on the right, then how many items and how much in all with `corner` on the right: the Stock
// page's Edit, a count's Matched label); tap the name or the stats to open or close. The header stays stuck under
// `stickTop` until its last product has scrolled past; the products (`children`) sit in the body, one to a row on a
// phone and two from sm
export function GodownShell({
  id,
  name,
  tags,
  items,
  quantity,
  corner,
  status,
  isActive = true,
  startOpen = true,
  stickTop,
  empty,
  grid = "stock",
  collapsible = true,
  children,
  propertyType,
}: {
  // off on a page holding one godown (a godown just counted): always open, no arrow
  collapsible?: boolean;
  id: string;
  // Godown or Office before the name; left out where it isn't known (a count's day)
  propertyType?: "godown" | "office";
  name: string;
  tags?: ReactNode;
  items: number;
  // left out while a godown is being counted (a blind count)
  quantity?: number;
  corner?: ReactNode;
  // a row above the name, at the right, as an order tile's status (a stock take's Counting / Counted)
  status?: ReactNode;
  isActive?: boolean;
  startOpen?: boolean;
  // the sticky header's top: under the page header and its filters (the Stock page), or the header alone
  stickTop: "top-16" | "top-[7.25rem]";
  // shown in the body when it holds nothing
  empty?: string;
  // the products' grid: two to a row on a phone, four on a desktop (a godown's page), or as many cards of one size as fit
  // (a count's day: the same card at every width)
  grid?: "stock" | "fixed";
  children: ReactNode;
}) {
  const t = useTranslations("stock.godowns");
  const [open, setOpen] = useState(startOpen);
  const bodyId = `godown-${id}`;

  return (
    <section
      className={cn(
        // (clip, not hidden: the header stays stuck to the page while its products scroll by)
        "overflow-clip rounded-control border",
        isActive
          ? "on-ivory border-ivory bg-ivory text-chestnut"
          : "border-dashed border-ivory/60 text-ivory",
      )}
    >
      <header
        className={cn(
          "sticky z-10 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 rounded-t-control py-3 pl-4 pr-3",
          stickTop,
          isActive ? "bg-ivory" : "bg-chestnut",
        )}
      >
        {/* the status, on its own row above the name, at the right */}
        {status && <span className="col-span-2 row-start-1 justify-self-end">{status}</span>}

        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen((v) => !v)}
          disabled={!isActive || !collapsible}
          className={cn("row-span-2 grid grid-rows-subgrid items-center text-left", status && "row-start-2")}
        >
          <span className="flex flex-wrap items-center gap-2">
            <h2 className="min-w-0 truncate font-heading font-bold leading-7 flex gap-2 items-center">
              {propertyType && <span className="text-md">{propertyType === "office" ? t("office") : t("godown")}</span>}
              <span className="text-xl">{name}</span>
            </h2>
            {tags}
          </span>
          <span className="flex gap-4 text-sm">
            <span className="flex items-baseline gap-2">
              <span className="opacity-70">{t("items", { count: items })}</span>
              <span className="tabular font-semibold">{items.toLocaleString("en-IN")}</span>
            </span>

            {quantity !== undefined && (
              <span className="flex items-baseline gap-2">
                <span className="opacity-70">{t("quantity")}</span>
                <span className="tabular font-semibold">{quantity.toLocaleString("en-IN")}</span>
              </span>
            )}
          </span>
        </button>

        {/* the arrow, in line with the name */}
        {isActive && collapsible && (
          <button
            type="button"
            tabIndex={-1}
            aria-hidden
            onClick={() => setOpen((v) => !v)}
            className={cn("col-start-2 grid size-9 place-items-center justify-self-end", status ? "row-start-2" : "row-start-1")}
          >
            <ChevronDown className={cn("size-5 transition-transform", open && "rotate-180")} />
          </button>
        )}

        {/* in line with the stats: Edit (the Stock page) or Matched (a count) */}
        {corner && (
          <span className={cn("col-start-2 justify-self-end", status ? "row-start-3" : "row-start-2")}>{corner}</span>
        )}
      </header>

      {/* what it holds */}
      {isActive && open && (
        <div id={bodyId} className="border-t border-chestnut/15 p-3">
          {empty ? (
            <p className="py-4 text-center text-sm text-chestnut/70">{empty}</p>
          ) : (
            <ul
              className={
                grid === "fixed"
                  ? "grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2"
                  : "grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4"
              }
            >
              {children}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
