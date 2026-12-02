"use client";

import { X } from "lucide-react";
import { useEffect, useId } from "react";
import { createPortal } from "react-dom";

import { cn } from "~/lib/utils";

// every sheet and drawer follows one rule: up from the bottom on phones, in from the right from 640px;
// ivory with chestnut ink, over a scrim. The close button and the arrow tab close it; a tap on the scrim
// and Escape only close a sheet that holds nothing to lose (`dismissible`, e.g. the More menu)
export function Sheet({
  open,
  title,
  closeLabel,
  onClose,
  visual,
  actions,
  dismissible = false,
  bareHeader = false,
  popup = false,
  children,
}: {
  // a card in the middle of the dimmed, blurred page, as a product's details card, instead of a sheet from the edge
  // (an Others entry's party detail form)
  popup?: boolean;
  // no line under the header and less room around it (a product's details: Active on the left, ✕ on the right)
  bareHeader?: boolean;
  open: boolean;
  title: string;
  closeLabel: string;
  onClose: () => void;
  // shown in place of the title (the logo, a product's pack sizes); the title is then read out but not shown
  visual?: React.ReactNode;
  // small buttons shown in place of the close button; the arrow tab on the edge still closes the sheet
  actions?: React.ReactNode;
  dismissible?: boolean;
  children: React.ReactNode;
}) {
  const titleId = useId();

  // the page behind doesn't scroll while a sheet is open; padding takes the scrollbar's place so nothing shifts
  useEffect(() => {
    if (!open) return;
    const { overflow, paddingRight } = document.body.style;
    const scrollbar = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = "hidden";
    if (scrollbar > 0) document.body.style.paddingRight = `${scrollbar}px`;
    return () => {
      document.body.style.overflow = overflow;
      document.body.style.paddingRight = paddingRight;
    };
  }, [open]);

  // Escape closes a dismissible sheet while it's open
  useEffect(() => {
    if (!open || !dismissible) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, dismissible, onClose]);

  if (!open) return null;

  // drawn straight into the page's body, so a card it's opened from (one that moves or animates) can't hold it in
  // place of the screen: it always covers the whole window, header included
  return createPortal(
    <div
      className={cn(
        "fixed inset-0 z-50 flex",
        popup ? "animate-fade-in items-center justify-center p-4" : "items-end justify-center sm:items-stretch sm:justify-end",
      )}
    >
      {/* the scrim: a tap on it closes only a dismissible sheet, so a half-filled form is never lost */}
      <div
        aria-hidden
        onClick={dismissible ? onClose : undefined}
        className={cn("absolute inset-0", popup ? "bg-[rgba(30,12,6,0.62)] backdrop-blur-[3px]" : "bg-black/50")}
      />

      {/* the panel: title and close button, then the content (which scrolls inside it) */}
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cn(
          "on-ivory relative flex w-full flex-col bg-ivory text-chestnut",
          popup
            ? "max-h-[calc(100dvh-2rem)] max-w-md animate-zoom-in rounded-control shadow-[0_12px_40px_rgba(0,0,0,0.4)]"
            : "max-h-[92dvh] animate-sheet-up rounded-t-control sm:h-full sm:max-h-none sm:max-w-md sm:animate-sheet-left sm:rounded-none sm:rounded-l-control",
        )}
      >
        <header
          className={cn(
            "flex shrink-0 items-center justify-between gap-3 px-5",
            bareHeader ? "pb-2 pt-3" : "border-b border-chestnut/15 py-4",
          )}
        >
          {visual ? (
            <div className="min-w-0 flex-1">
              <h2 id={titleId} className="sr-only">
                {title}
              </h2>
              {visual}
            </div>
          ) : (
            <h2 id={titleId} className="font-heading text-2xl font-bold">
              {title}
            </h2>
          )}
          {actions ? (
            <div className="flex shrink-0 items-center gap-1.5">{actions}</div>
          ) : (
            <button
              type="button"
              aria-label={closeLabel}
              onClick={onClose}
              className={cn(
                "grid shrink-0 place-items-center rounded-control",
                // a popup's ✕ as a product's details card has it: no edge, a light tint on hover
                popup ? "p-2 hover:bg-chestnut/8" : "size-11 border border-chestnut/60 hover:border-chestnut",
              )}
            >
              <X className="size-5" aria-hidden />
            </button>
          )}
        </header>
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      </section>
    </div>,
    document.body,
  );
}
