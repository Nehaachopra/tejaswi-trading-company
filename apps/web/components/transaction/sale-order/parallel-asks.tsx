"use client";

import { UserRound } from "lucide-react";
import { useState } from "react";

import { ConfirmDialog } from "~/components/ui/confirm-dialog";
import { cn } from "~/lib/utils";

import type { Clash, ClashAnswer } from "./parallel";
import { ItemName } from "./rows-stage";
import { useSaleOrder } from "./state";

// Edit's Save when another edit of the order was saved meanwhile: first everything they changed that wasn't touched
// here, in one popup (Accept takes it all, Reject keeps those items as they are on this form); then each item both changed, one at a time
export function ParallelAsks() {
  const { t, askingEdit, answerChanges, answerClash } = useSaleOrder();
  if (!askingEdit) return null;
  const clash = askingEdit.clash;

  if (!clash)
    return (
      <ConfirmDialog
        key="changes"
        open
        mustAnswer
        tone="plain"
        sideBySide
        title={t("parallel.keepAsk", { name: askingEdit.who })}
        body={
          // each item, then who changed it and what they changed
          <div className="mt-2 flex flex-col gap-4">
            {askingEdit.changes.map((c) => (
              <div key={c.key} className="flex flex-col gap-2.5 border-t border-chestnut/15 pt-4 first:border-t-0 first:pt-0">
                <ItemName names={c.names} />
                <div className="rounded-control border border-chestnut/25 px-3.5 py-3">
                  <WhatChanged who={askingEdit.who} was={c.was} now={c.now} />
                </div>
              </div>
            ))}
          </div>
        }
        confirmLabel={t("parallel.accept")}
        cancelLabel={t("parallel.reject")}
        busy={false}
        onConfirm={() => answerChanges(true)}
        onCancel={() => answerChanges(false)}
      />
    );

  return <ClashAsk key={clash.key} clash={clash} who={askingEdit.who} onAnswer={answerClash} />;
}

// who changed an item, and under it what they did on the left (added or removed the item, or updated its quantity) and on the right the quantity before
// struck through (none on one they added) and the new one (0 when they took it off)
function WhatChanged({ who, was, now }: { who: string; was: number | null; now: number | null }) {
  const { t } = useSaleOrder();
  const n = (v: number) => `× ${v.toLocaleString("en-IN")}`;
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-1">
      <span className="flex min-w-0 items-center gap-1.5 text-base font-bold">
        <UserRound className="size-4 shrink-0" aria-hidden />
        <span className="truncate">{who}</span>
      </span>
      <span className="flex items-baseline justify-between gap-4">
        <span>{t(was === null ? "parallel.addedItem" : now === null ? "parallel.removedItem" : "parallel.updatedQuantity")}</span>
        <span className="tabular flex shrink-0 items-baseline gap-2 text-base">
          {was !== null && <s className="opacity-60">{n(was)}</s>}
          <b>{n(now ?? 0)}</b>
        </span>
      </span>
    </span>
  );
}

// an item both changed: the question as the heading, the item, then a choice per person: who, and under it what they changed on the left
// and the change itself on the right. One is picked (neither is to start with), then Continue
function ClashAsk({ clash, who, onAnswer }: { clash: Clash; who: string; onAnswer: (answer: ClashAnswer) => void }) {
  const { t } = useSaleOrder();
  const [picked, setPicked] = useState<ClashAnswer | null>(null);
  // Continue tapped with neither picked
  const [tried, setTried] = useState(false);
  const { was, theirs, yours } = clash;
  const choices: { key: ClashAnswer; name: string; now: number | null }[] = [
    { key: "theirs", name: who, now: theirs },
    { key: "yours", name: t("parallel.you"), now: yours },
  ];
  return (
    <ConfirmDialog
      open
      mustAnswer
      tone="plain"
      title={t("parallel.ask")}
      body={
        <div className="flex flex-col gap-4">
          <ItemName names={clash.names} />
          <div role="radiogroup" aria-label={t("parallel.ask")} className="flex flex-col gap-2.5">
            {choices.map((c) => (
              <button
                key={c.key}
                type="button"
                role="radio"
                aria-checked={picked === c.key}
                onClick={() => setPicked(c.key)}
                className={cn(
                  "flex w-full items-center gap-3 rounded-control border px-3.5 py-3 text-left",
                  picked === c.key
                    ? "border-chestnut bg-chestnut/[0.06]"
                    : tried && picked === null
                      ? "border-danger"
                      : "border-chestnut/25 hover:border-chestnut/60",
                )}
              >
                <span aria-hidden className="grid size-5 shrink-0 place-items-center rounded-full border-2 border-chestnut">
                  {picked === c.key && <span className="size-2.5 rounded-full bg-chestnut" />}
                </span>
                <WhatChanged who={c.name} was={was} now={c.now} />
              </button>
            ))}
          </div>
        </div>
      }
      confirmLabel={t("parallel.continue")}
      cancelLabel={null}
      busy={false}
      error={tried && picked === null ? t("parallel.pickOne") : null}
      onConfirm={() => (picked ? onAnswer(picked) : setTried(true))}
      onCancel={() => {}}
    />
  );
}
