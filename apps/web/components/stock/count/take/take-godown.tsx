"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { FieldMessage } from "~/components/ui/field-message";
import { Spinner } from "~/components/ui/icons/spinner";
import { ADD_ON_IVORY } from "~/components/ui/page-styles";
import { toast } from "~/components/ui/toast";
import { cn } from "~/lib/utils";
import type { RouterOutputs } from "@repo/trpc/client";
import { useCountActions, useCountingGodown } from "~/providers/stock-count";

import { GODOWN_TAG, GodownShell } from "../../godowns/godown-shell";
import { AddCountProducts } from "./add-count-products";
import { countError } from "./count-error";
import { CountPackCard, groupLines } from "./count-pack-card";

type TakeGodown = RouterOutputs["inventory"]["stockCount"]["take"]["godowns"][number];

// one godown to count, as the Stock page's card: its name and tags, how many items (no quantity: the count is blind)
// and, where the Stock page has Edit, where it stands (Counted filled green). Opening it begins its count
export function TakeGodownCard({ godown }: { godown: TakeGodown }) {
  const t = useTranslations("stock.count.take");
  const tg = useTranslations("stock.godowns");
  const counted = godown.status === "submitted";
  return (
    <GodownShell
      id={godown.godownId}
      name={godown.godownName}
      stickTop="top-16"
      startOpen={false}
      items={godown.items}
      tags={
        <>
          {godown.isMain && <span className={GODOWN_TAG}>{tg("main")}</span>}
          {godown.type === "office" && <span className={GODOWN_TAG}>{tg("office")}</span>}
        </>
      }
      corner={
        <span
          className={cn(
            "inline-flex min-h-9 items-center rounded-control border px-3 text-sm font-semibold",
            counted ? "border-success bg-success text-ivory" : "border-current",
          )}
        >
          {t(counted ? "statusCounted" : godown.status === "counting" ? "statusCounting" : "statusNotCounted")}
        </span>
      }
    >
      <CountingList godownId={godown.godownId} submitted={counted} />
    </GodownShell>
  );
}

// an opened godown's list (begun as it opens): its products with Counted, then + Product and Submit. Counts save as
// typed, so leaving and coming back keeps them; a submitted godown shows what was counted, plain
function CountingList({ godownId, submitted }: { godownId: string; submitted: boolean }) {
  const t = useTranslations("stock.count.take");
  const router = useRouter();
  const { godown, loading, loadFailed } = useCountingGodown(godownId, !submitted);
  const { saveCount, submit, submitting } = useCountActions();
  const [values, setValues] = useState<Record<string, string>>({});
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  // counts typed but not yet sent, by line
  const pending = useRef(new Map<string, { timer: ReturnType<typeof setTimeout>; value: string }>());
  const saving = useRef(new Set<Promise<unknown>>());

  // each line's count as saved, taken once; what's typed here stays
  useEffect(() => {
    if (!godown) return;
    setValues((v) => {
      const next = { ...v };
      for (const l of godown.lines) if (!(l.id in next)) next[l.id] = l.countedQuantity === null ? "" : String(l.countedQuantity);
      return next;
    });
  }, [godown]);

  // send one line's count
  const send = (id: string, v: string) => {
    pending.current.delete(id);
    const p = saveCount({ id, quantity: v === "" ? null : Number(v) })
      .catch((err: unknown) => setError(t(`errors.${countError(err)}`)))
      .finally(() => saving.current.delete(p));
    saving.current.add(p);
  };

  // a count typed: kept here at once, saved a moment after typing stops
  const change = (id: string, v: string) => {
    setError(null);
    setValues((all) => ({ ...all, [id]: v }));
    clearTimeout(pending.current.get(id)?.timer);
    pending.current.set(id, { timer: setTimeout(() => send(id, v), 400), value: v });
  };

  // closed or left: whatever is still waiting is sent at once
  const flush = () => {
    for (const [id, { timer, value }] of pending.current) {
      clearTimeout(timer);
      send(id, value);
    }
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => () => flushRef.current(), []);

  if (!godown) {
    return <li className="col-span-full flex justify-center py-6 text-chestnut/70">{loadFailed ? t("loadError") : loading ? <Spinner /> : null}</li>;
  }

  const { groups, lineOf } = groupLines(godown.lines);
  const empty = godown.lines.filter((l) => (values[l.id] ?? "") === "").length;
  const readOnly = submitted || godown.status === "submitted";

  async function submitGodown() {
    setAttempt((n) => n + 1);
    setError(null);
    if (empty > 0) return;
    // the counts still waiting go first
    flush();
    await Promise.all(saving.current);
    try {
      const { done } = await submit({ godownId });
      toast.success(t("submitted", { godown: godown!.godownName }));
      if (done) {
        toast.success(t("dayDone"));
        router.push("/stock/count");
      }
    } catch (err) {
      setError(t(`errors.${countError(err)}`));
    }
  }

  return (
    <>
      {groups.length === 0 && <li className="col-span-full py-4 text-center text-sm text-chestnut/70">{t("nothingListed")}</li>}
      {groups.map((g) => (
        <CountPackCard key={g.key} group={g} lineOf={lineOf} values={values} onChange={change} readOnly={readOnly} attempt={readOnly ? 0 : attempt} />
      ))}

      {/* + Product above Submit, then the one line saying what's wrong */}
      {!readOnly && (
        <li className="col-span-full flex flex-col gap-3 pt-1">
          <button type="button" onClick={() => setAdding(true)} className={cn(ADD_ON_IVORY, "sm:w-full")}>
            <Plus className="size-4" aria-hidden /> {t("product")}
          </button>
          <button
            type="button"
            onClick={() => void submitGodown()}
            disabled={submitting}
            className="flex min-h-12 w-full items-center justify-center rounded-control bg-chestnut font-heading text-lg font-bold text-ivory"
          >
            {submitting ? <Spinner /> : t("submit")}
          </button>
          {attempt > 0 && empty > 0 && <FieldMessage className="mt-0">{t("errors.countAll", { n: empty })}</FieldMessage>}
          {error && <FieldMessage className="mt-0">{error}</FieldMessage>}
          <AddCountProducts open={adding} godownId={godownId} listed={new Set(godown.lines.map((l) => l.productId))} onClose={() => setAdding(false)} />
        </li>
      )}
    </>
  );
}
