"use client";

import { X } from "lucide-react";
import { useEffect, useId } from "react";

import { FieldMessage } from "./field-message";
import { Spinner } from "./icons/spinner";
import { ICON_BUTTON } from "./page-styles";

// asks before something that can't be undone; Cancel has the focus, so Enter never destroys by accident. A plain one
// (a question, nothing destroyed) has a chestnut answer, and that answer has the focus
export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel,
  busy,
  onConfirm,
  onCancel,
  tone = "danger",
  extra,
  sideBySide = false,
  mustAnswer = false,
  closeLabel,
  error = null,
}: {
  // why its answer can't go on yet (nothing picked in its body), under the answers
  error?: string | null;
  // given: a ✕ at the top right, named this, that closes it as a tap outside does
  closeLabel?: string;
  // closed only by one of its answers: a tap outside and Escape do nothing (packs moved before a count began?)
  mustAnswer?: boolean;
  // a plain one's two short answers side by side, as a danger one's (a godown's count: Keep counting | Submit)
  sideBySide?: boolean;
  // a plain one's second answer, under the first and as strong (New product / Change all, then Undo below)
  extra?: { label: string; busy: boolean; onClick: () => void };
  open: boolean;
  title: string;
  body: React.ReactNode;
  confirmLabel: string;
  // null: one answer only, across the popup (nothing else can be done)
  cancelLabel: string | null;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  tone?: "danger" | "plain";
}) {
  const plain = tone === "plain";
  const titleId = useId();
  const bodyId = useId();

  // Escape cancels, unless the action is already running
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) =>
      e.key === "Escape" && !mustAnswer && !busy && !extra?.busy && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, extra?.busy, onCancel, mustAnswer]);

  if (!open) return null;

  return (
    // (a popup taller than the screen scrolls: it starts with its heading at the top, its answers reached by scrolling;
    // one that fits sits in the middle)
    <div className="fixed inset-0 z-50 overflow-y-auto">
      {/* the scrim: a tap on it cancels (not one that must be answered) */}
      <button
        type="button"
        aria-label={cancelLabel ?? title}
        tabIndex={-1}
        onClick={() => !mustAnswer && !busy && !extra?.busy && onCancel()}
        className="fixed inset-0 bg-black/50"
      />
      <div className="pointer-events-none grid min-h-full place-items-center p-4">
        {/* the question, and the two answers */}
        <section
          role="alertdialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={bodyId}
          className="on-ivory pointer-events-auto relative flex w-full max-w-sm flex-col gap-5 rounded-control bg-ivory p-6 text-chestnut"
        >
          <div>
            <div className="flex items-start justify-between gap-3">
              <h2 id={titleId} className="font-heading text-2xl font-bold">
                {title}
              </h2>
              {closeLabel && (
                <button
                  type="button"
                  onClick={onCancel}
                  disabled={busy || extra?.busy}
                  aria-label={closeLabel}
                  className={`${ICON_BUTTON} -mr-2 -mt-0.5 shrink-0 p-2`}
                >
                  <X className="size-5" aria-hidden />
                </button>
              )}
            </div>
            <div id={bodyId} className="mt-1 text-sm text-chestnut/80">
              {body}
            </div>
          </div>
          {/* the two answers, each with room inside; a plain one's stacked, its answer on top, so long labels never squeeze */}
          <div
            className={
              cancelLabel === null
                ? "grid"
                : plain && !sideBySide
                  ? "flex flex-col-reverse gap-2"
                  : "grid grid-cols-2 gap-2"
            }
          >
            {cancelLabel !== null && (
              <button
                type="button"
                autoFocus={!plain}
                onClick={onCancel}
                disabled={busy || extra?.busy}
                className="min-h-12 rounded-control border border-chestnut/60 px-4 py-2 font-medium leading-tight hover:border-chestnut disabled:opacity-40"
              >
                {cancelLabel}
              </button>
            )}
            {extra && (
              <button
                type="button"
                onClick={extra.onClick}
                disabled={busy || extra.busy}
                aria-busy={extra.busy}
                className="flex min-h-12 items-center justify-center gap-2 rounded-control bg-chestnut px-4 py-2 font-heading text-lg font-bold leading-tight text-ivory disabled:not-aria-busy:opacity-40 aria-busy:opacity-80"
              >
                {extra.busy && <Spinner className="size-5" />}
                {extra.label}
              </button>
            )}
            <button
              type="button"
              autoFocus={plain}
              // a tap with its error showing brings the error back
              data-recheck={error ? true : undefined}
              onClick={onConfirm}
              disabled={busy || extra?.busy}
              aria-busy={busy}
              className={`flex min-h-12 items-center justify-center gap-2 rounded-control px-4 py-2 font-heading text-lg font-bold leading-tight text-ivory aria-busy:opacity-80 ${plain ? "bg-chestnut" : "bg-danger"}`}
            >
              {busy && <Spinner className="size-5" />}
              {confirmLabel}
            </button>
          </div>
          {error && <FieldMessage className="-mt-2">{error}</FieldMessage>}
        </section>
      </div>
    </div>
  );
}
