"use client";

import { UserRound } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "~/lib/utils";

import { PACK_TAG, ProductHead } from "../transaction/shared/product-details-card";
import { ConfirmDialog } from "./confirm-dialog";

type Answer = { label: string; onClick: () => void };

// a change alert: the popup that says what changed meanwhile (a price, the stock, an order's items) when Cart, Next or
// Save is tapped, and asks what to do. Every one is the same: the heading, what changed (AlertProduct, or an AlertPerson
// for each person who changed something), the question, and its answers: No on the left and Yes on the right, or one
// across. Closed only by an answer
export function ChangeAlert({
  heading,
  children,
  question,
  yes,
  no = null,
  busy = false,
  error = null,
}: {
  heading: string;
  children?: ReactNode;
  question?: ReactNode;
  yes: Answer;
  // none: one answer only
  no?: Answer | null;
  busy?: boolean;
  // why Yes can't go on yet (no one ticked), under the answers
  error?: string | null;
}) {
  return (
    <ConfirmDialog
      open
      mustAnswer
      tone="plain"
      sideBySide
      title={heading}
      body={
        <div className="mt-2 flex flex-col gap-4 text-chestnut">
          {children}
          {question && <p className="font-semibold">{question}</p>}
        </div>
      }
      confirmLabel={yes.label}
      cancelLabel={no?.label ?? null}
      busy={busy}
      error={error}
      onConfirm={yes.onClick}
      onCancel={() => no?.onClick()}
    />
  );
}

// a figure of the product, its name on the left; on the right the one before struck through (when it changed) and the
// one now. `total`: what the rows above come to, a line over it
export type AlertRow = { label: string; was?: string | null; now: string; total?: boolean };

// packs as an alert's rows write them
export const alertPacks = (n: number) => `× ${n.toLocaleString("en-IN")}`;

// those rows: what each is on the left, its figures on the right
export function AlertRows({ rows }: { rows: AlertRow[] }) {
  return (
    <div className="flex flex-col gap-1.5">
      {rows.map((r) => (
        <div
          key={r.label}
          className={cn("tabular flex items-baseline justify-between gap-4", r.total && "border-t border-chestnut/15 pt-1.5")}
        >
          <span>{r.label}</span>
          <span className="flex min-w-0 flex-wrap items-baseline justify-end gap-x-2 text-right text-base">
            {r.was != null && r.was !== r.now && <s className="opacity-60">{r.was}</s>}
            <b>{r.now}</b>
          </span>
        </div>
      ))}
    </div>
  );
}

// what an alert calls a product; an order's item has no brand (blank), and no photo
export type AlertNames = { category: string; sub: string; brand: string; pack: string };

// a product in an alert, edged as a product's card: its pack size, the photo with the brand and name, and category |
// sub-category beside it (as the product details card), then its rows. With `onCheck`, a checkbox beside the card: one
// of several products to pick from
export function AlertProduct({
  names,
  image = null,
  rows = [],
  checked = false,
  onCheck,
  invalid = false,
}: {
  names: AlertNames;
  image?: string | null;
  rows?: AlertRow[];
  checked?: boolean;
  onCheck?: (checked: boolean) => void;
  // answered with none ticked: the checkbox is red
  invalid?: boolean;
}) {
  const card = (
    <div className="flex min-w-0 flex-1 flex-col gap-3 rounded-control border border-chestnut/15 p-3.5">
      <span className={PACK_TAG}>{names.pack}</span>
      <ProductHead
        top
        group={{ brand: names.brand, name: null, categoryName: names.category, subCategoryName: names.sub }}
        pack={{ imageUrl: image }}
      />
      {rows.length > 0 && <AlertRows rows={rows} />}
    </div>
  );
  if (!onCheck) return card;
  return (
    <label className="flex min-w-0 cursor-pointer items-center gap-3">
      <AlertCheck checked={checked} onCheck={onCheck} invalid={invalid} />
      {card}
    </label>
  );
}

// an alert's checkbox
function AlertCheck({ checked, onCheck, invalid }: { checked: boolean; onCheck: (checked: boolean) => void; invalid: boolean }) {
  return (
    <input
      type="checkbox"
      checked={checked}
      aria-invalid={invalid}
      onChange={(e) => onCheck(e.target.checked)}
      className="size-4.5 shrink-0 accent-chestnut aria-invalid:outline-2 aria-invalid:outline-danger"
    />
  );
}

// one person's change: who did it, then what they changed (an AlertProduct each). With `onCheck`, a checkbox before who:
// only when two people changed the same product, to pick whose change stays
export function AlertPerson({
  who,
  checked = false,
  onCheck,
  invalid = false,
  children,
}: {
  who: string;
  checked?: boolean;
  onCheck?: (checked: boolean) => void;
  // answered with no one ticked: the checkbox is red
  invalid?: boolean;
  children: ReactNode;
}) {
  const name = (
    <>
      <UserRound className="size-4 shrink-0" aria-hidden />
      <span className="truncate">{who}</span>
    </>
  );
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {onCheck ? (
        <label className="flex min-h-9 min-w-0 cursor-pointer items-center gap-2 text-base font-bold">
          <AlertCheck checked={checked} onCheck={onCheck} invalid={invalid} />
          {name}
        </label>
      ) : (
        <p className="flex min-w-0 items-center gap-2 text-base font-bold">{name}</p>
      )}
      {children}
    </div>
  );
}
