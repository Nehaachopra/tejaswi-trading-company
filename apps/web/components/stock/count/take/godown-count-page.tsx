"use client";

import { ArrowLeft, Plus, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { ConfirmDialog } from "~/components/ui/confirm-dialog";
import { FieldMessage } from "~/components/ui/field-message";
import { Spinner } from "~/components/ui/icons/spinner";
import { PAGE } from "~/components/ui/page-styles";
import { toast } from "~/components/ui/toast";
import {
  useCountActions,
  useCountingGodown,
  useSubmittedGodown,
  useTakeCount,
} from "~/providers/stock-count";
import { useCountLogin } from "~/providers/count-login";

import { ComparedGodown } from "../count-day";
import type { CountLine } from "../count-product";
import { ResolveSheet } from "../resolve-sheet";

import { AddCountProducts } from "./add-count-products";
import { countError } from "./count-error";
import { CountPackCard, groupLines } from "./count-pack-card";
import { CountStatus, GodownIcon, GodownTags, useIsPaused } from "./take-godown";

// /stock/count/take/[godownId]: one godown or office counted on its own page, in History's centred column: back to
// today's godowns, the godown's name and tags with its status, then its products with Counted, the dashed + Product
// card after them, and Submit. Counts save as typed (the first one begins the godown), so leaving keeps them; a
// submitted godown turns into the day page's card for it: App, Counted, Difference, and Resolve on each mismatch
export function CountGodownPage({ godownId, isAdmin }: { godownId: string; isAdmin: boolean }) {
  const t = useTranslations("stock.count.take");
  const tg = useTranslations("stock.godowns");
  const { godown, loading, loadFailed } = useCountingGodown(godownId);
  const { take } = useTakeCount();
  // submitted: the day page's card for this godown, App quantity revealed, mismatches resolvable
  const submittedNow = godown?.status === "submitted";
  const { compared, loadFailed: comparedFailed } = useSubmittedGodown(godownId, submittedNow);
  const [resolving, setResolving] = useState<CountLine | null>(null);
  const { saveCount, submit, submitting, removeProduct, removing, cancelGodown, cancellingGodown, resumeGodown, resuming } =
    useCountActions();
  const router = useRouter();
  // (Resolve shows for an admin, logged in to the app or to the count)
  const { counter } = useCountLogin();
  // begun: the godown is locked till it's submitted or reset (closing the tab asks first)
  const begun = godown?.status === "counting";
  // an hour with no count typed: paused (unlocked; stock may have moved meanwhile). Asked, and answered, before anything
  // else here: keep the counts (it locks again) or reset them
  const paused = useIsPaused(begun ? (godown?.lockedUntil ?? null) : null);
  const [cancelling, setCancelling] = useState(false);
  useEffect(() => {
    if (!begun) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [begun]);
  // a pack size added while counting, about to be taken off (asks first)
  const [removingPack, setRemovingPack] = useState<{ productId: string; label: string } | null>(
    null,
  );
  const [values, setValues] = useState<Record<string, string>>({});
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // counts typed but not yet sent, by pack size; saves go one after another (the first begins the godown)
  const pending = useRef(
    new Map<string, { timer: ReturnType<typeof setTimeout>; value: string }>(),
  );
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  // each pack size's count as last read from the server
  const fromServer = useRef(new Map<string, string>());
  // each pack size's count as saved, taken once; later, a count changed on another phone comes in, unless this one is
  // still typing that pack size
  useEffect(() => {
    if (!godown) return;
    setValues((v) => {
      const next = { ...v };
      for (const l of godown.lines) {
        const saved = l.countedQuantity === null ? "" : String(l.countedQuantity);
        const before = fromServer.current.get(l.productId);
        if (!(l.productId in next)) next[l.productId] = saved;
        else if (before !== undefined && before !== saved && !pending.current.has(l.productId))
          next[l.productId] = saved;
        fromServer.current.set(l.productId, saved);
      }
      return next;
    });
  }, [godown]);

  // send one pack size's count, after those before it
  const send = (productId: string, v: string) => {
    pending.current.delete(productId);
    chain.current = chain.current
      .then(() => saveCount({ godownId, productId, quantity: v === "" ? null : Number(v) }))
      .catch((err: unknown) => setError(t(`errors.${countError(err)}`)));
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

  const tags = take?.godowns.find((g) => g.godownId === godownId);

  const lines = godown?.lines ?? [];
  const groups = groupLines(lines);
  const added = new Set(lines.filter((l) => l.added).map((l) => l.productId));

  // take an added pack size off the list: what's waiting to save for it is dropped, and so is its count here
  async function removePack() {
    if (!removingPack) return;
    const { productId } = removingPack;
    clearTimeout(pending.current.get(productId)?.timer);
    pending.current.delete(productId);
    try {
      await chain.current;
      await removeProduct({ godownId, productId });
      setValues((all) => {
        const next = { ...all };
        delete next[productId];
        return next;
      });
      setRemovingPack(null);
    } catch (err) {
      setRemovingPack(null);
      setError(t(`errors.${countError(err)}`));
    }
  }
  const empty = lines.filter((l) => (values[l.productId] ?? "") === "").length;
  // Submit: every pack size counted, then asks first (counts can't change after)
  function askSubmit() {
    setAttempt((n) => n + 1);
    setError(null);
    if (empty === 0) setConfirming(true);
  }

  // Cancel: what's waiting to save is dropped, this godown's counts are wiped, it unlocks, and back to today's godowns
  async function stopCounting() {
    for (const { timer } of pending.current.values()) clearTimeout(timer);
    pending.current.clear();
    try {
      await chain.current;
      await cancelGodown({ godownId });
      setCancelling(false);
      router.push("/stock/count/take");
    } catch (err) {
      setCancelling(false);
      setError(t(`errors.${countError(err)}`));
    }
  }

  // paused, Keep counts: it locks again and counting carries on
  async function keepCounts() {
    try {
      await resumeGodown({ godownId });
    } catch (err) {
      setError(t(`errors.${countError(err)}`));
    }
  }

  async function submitGodown() {
    // the counts still waiting go first
    flush();
    await chain.current;
    try {
      const { done } = await submit({ godownId });
      setConfirming(false);
      toast.success(t("submitted", { godown: godown!.godownName }));
      if (done) toast.success(t("dayDone"));
    } catch (err) {
      setConfirming(false);
      setError(t(`errors.${countError(err)}`));
    }
  }

  return (
    <main className={`${PAGE} pb-16`}>
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-3">
        {/* back to today's godowns, always: counts save as typed (any still waiting go on leaving), and a godown being
            counted stays locked, showing Counting on its card, till it's submitted or reset (or an hour passes idle) */}
        <Link
          href="/stock/count/take"
          className="inline-flex min-h-11 w-fit items-center gap-2 text-sm text-ivory/80 hover:text-ivory"
        >
          <ArrowLeft className="size-4" aria-hidden /> {t("title")}
        </Link>

        {!godown ? (
          <p className="flex justify-center py-12 text-ivory/70">
            {loadFailed ? t("loadError") : loading ? <Spinner /> : null}
          </p>
        ) : submittedNow ? (
          // submitted: the godown as the day page shows it, App quantity revealed, Resolve on each mismatch
          compared ? (
            <ComparedGodown
              godown={compared}
              isAdmin={isAdmin || counter?.role === "admin"}
              onResolve={setResolving}
              collapsible={false}
            />
          ) : (
            <p className="flex justify-center py-12 text-ivory/70">
              {comparedFailed ? t("loadError") : <Spinner />}
            </p>
          )
        ) : (
          <section className="on-ivory overflow-clip rounded-control bg-ivory text-chestnut">
            {/* the godown, as its card's header: name and tags, items, and its status; stuck under the page header until the
                last product scrolls past, as on the Stock page */}
            <header className="sticky top-16 z-10 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 rounded-t-control bg-ivory py-3 pl-4 pr-3">
              <span className="flex flex-wrap items-center gap-2">
                <h1 className="flex min-w-0 items-center gap-2 font-heading text-xl font-bold leading-7">
                  {tags && <GodownIcon type={tags.type} />}
                  <span className="truncate">{godown.godownName}</span>
                </h1>
                {tags && <GodownTags godown={tags} />}
              </span>
              <span className="text-sm">
                <b className="tabular">{lines.length.toLocaleString("en-IN")}</b>{" "}
                {tg("items", { count: lines.length })}
              </span>
              {/* Counting once its first count is typed */}
              <span className="col-start-2 row-start-2 justify-self-end">
                <CountStatus status={godown.status} mismatched={false} lockedUntil={godown.lockedUntil} />
              </span>
            </header>

            {/* its products, the dashed + Product card, then Submit */}
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2 border-t border-chestnut/15 p-3">
              {groups.length === 0 && (
                <li className="col-span-full py-4 text-center text-sm text-chestnut/70">
                  {t("nothingListed")}
                </li>
              )}
              {groups.map((g) => (
                <CountPackCard
                  key={g.key}
                  group={g}
                  values={values}
                  onChange={change}
                  attempt={attempt}
                  added={added}
                  onRemove={(productId, label) => setRemovingPack({ productId, label })}
                />
              ))}

              {/* + Product: the dashed card after the last product, as a sale's new product card */}
              <li className="flex min-w-0">
                <button
                  type="button"
                  onClick={() => setAdding(true)}
                  className="flex h-full min-h-48 w-full flex-col items-center justify-center gap-2 rounded-control border border-dashed border-chestnut/40 p-3.5 text-sm font-semibold transition-colors hover:bg-chestnut/[0.04]"
                >
                  <Plus className="size-6" aria-hidden />
                  {t("product")}
                </button>
              </li>

              {/* Reset count (always there; dimmed till a first count is typed) and Submit, across the card (side by side
                  from tablet up), then the one line saying what's wrong */}
              <li className="col-span-full flex flex-col items-end gap-2 pt-1">
                <div className="flex w-full flex-col gap-2 sm:flex-row">
                  <button
                    type="button"
                    onClick={() => setCancelling(true)}
                    disabled={!begun}
                    className="flex min-h-11 w-full items-center justify-center gap-2 rounded-control border border-chestnut px-5 text-sm font-semibold disabled:opacity-40 sm:flex-1"
                  >
                    <RotateCcw className="size-4" aria-hidden />
                    {t("cancelGodown")}
                  </button>
                  <button
                    type="button"
                    onClick={askSubmit}
                    disabled={submitting}
                    className="flex min-h-11 w-full items-center justify-center rounded-control bg-chestnut px-5 text-sm font-semibold text-ivory sm:flex-1"
                  >
                    {submitting ? <Spinner /> : t("submit")}
                  </button>
                </div>
                {attempt > 0 && empty > 0 && (
                  <FieldMessage className="mt-0">{t("errors.countAll", { n: empty })}</FieldMessage>
                )}
                {error && <FieldMessage className="mt-0">{error}</FieldMessage>}
                <AddCountProducts
                  open={adding}
                  godownId={godownId}
                  listed={new Set(godown.lines.map((l) => l.productId))}
                  onClose={() => setAdding(false)}
                />
              </li>
            </ul>
          </section>
        )}
      </div>
      <ResolveSheet line={resolving} onClose={() => setResolving(null)} />
      <ConfirmDialog
        open={!!removingPack}
        sideBySide
        title={t("removeTitle", {
          product: removingPack?.label ?? "",
          godown: godown?.godownName ?? "",
        })}
        body={null}
        confirmLabel={t("removeConfirm")}
        cancelLabel={t("removeKeep")}
        busy={removing}
        onConfirm={() => void removePack()}
        onCancel={() => setRemovingPack(null)}
      />
      {/* paused: keep the counts typed so far, or reset; answered, never dismissed */}
      <ConfirmDialog
        open={paused && !cancelling}
        tone="plain"
        sideBySide
        mustAnswer
        title={t("pausedTitle")}
        body={<p>{t("pausedBody", { godown: godown?.godownName ?? "" })}</p>}
        confirmLabel={t("pausedKeep")}
        cancelLabel={t("wipe")}
        busy={resuming || cancellingGodown}
        onConfirm={() => void keepCounts()}
        onCancel={() => void stopCounting()}
      />
      <ConfirmDialog
        open={cancelling}
        sideBySide
        title={t("cancelGodownTitle", { godown: godown?.godownName ?? "" })}
        body={<p>{t("cancelGodownBody")}</p>}
        confirmLabel={t("wipe")}
        cancelLabel={t("keep")}
        busy={cancellingGodown}
        onConfirm={() => void stopCounting()}
        onCancel={() => setCancelling(false)}
      />
      <ConfirmDialog
        open={confirming}
        tone="plain"
        sideBySide
        title={t("submitTitle", { godown: godown?.godownName ?? "" })}
        body={<p>{t("submitBody")}</p>}
        confirmLabel={t("submit")}
        cancelLabel={t("keep")}
        busy={submitting}
        onConfirm={() => void submitGodown()}
        onCancel={() => setConfirming(false)}
      />
    </main>
  );
}
