"use client";

import { ArrowLeft, Plus, RotateCcw } from "lucide-react";
import { useNavigate } from "~/lib/use-navigate";
import Link from "~/components/ui/app-link";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";

import { ConfirmDialog } from "~/components/ui/confirm-dialog";
import { FieldMessage } from "~/components/ui/field-message";
import { Spinner } from "~/components/ui/icons/spinner";
import { FilterPick, ListBar } from "~/components/ui/list-bar";
import { PageHead } from "~/components/ui/page-head";
import { MAIN_ON_IVORY, PAGE, QUIET_ON_IVORY } from "~/components/ui/page-styles";
import { toast } from "~/components/ui/toast";
import { packLabel, titleCase } from "~/lib/format";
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
import { CountInsights } from "./count-insights";
import { CountPackCard, groupLines } from "./count-pack-card";
import { GODOWN_TAG } from "../../godowns/godown-shell";

import { CountStatus, useIsPaused } from "./take-godown";

// /stock/count/take/[godownId]: one godown or office counted on its own page, laid out as /stock/<godown>: back to
// today's godowns, an ivory card with the name, its tags, its status, the pie of pack sizes counted, and Submit, + Product and Reset count; the list bar (category, sub-category
// and the search), then its products with Counted on an ivory card. No quantity (the count is blind). Counts save as typed (the first one begins the godown), so leaving keeps them; a
// submitted godown turns into the day page's card for it: App, Counted, Difference, and Resolve on each mismatch
export function CountGodownPage({ godownId, isAdmin }: { godownId: string; isAdmin: boolean }) {
  const t = useTranslations("stock.count.take");
  const tg = useTranslations("stock.godowns");
  const tp = useTranslations("products.items");
  const { godown, loading, loadFailed } = useCountingGodown(godownId);
  const { take } = useTakeCount();
  // submitted: the day page's card for this godown, App quantity revealed, mismatches resolvable
  const submittedNow = godown?.status === "submitted";
  const { compared, loadFailed: comparedFailed } = useSubmittedGodown(godownId, submittedNow);
  const [resolving, setResolving] = useState<CountLine | null>(null);
  const {
    saveCount,
    submit,
    submitting,
    removeProduct,
    removing,
    cancelGodown,
    cancellingGodown,
    resumeGodown,
    resuming,
  } = useCountActions();
  // (the popup stays, busy, until today's godowns are on screen)
  const router = useNavigate();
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
  // the filters: a category listed, then one of that category's sub-categories
  const [category, setCategory] = useState<string | null>(null);
  const [subCategory, setSubCategory] = useState<string | null>(null);
  const categories = [...new Set(groups.map((g) => g.categoryName))].sort();
  const subs = [
    ...new Set(groups.filter((g) => g.categoryName === category).map((g) => g.subCategoryName)),
  ].sort();

  // what's shown: the filters, then the search (every word typed in the brand, name, category, sub-category or a pack size)
  const [typed, setTyped] = useState("");
  const shown = useMemo(() => {
    const words = typed.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return groups
      .filter((g) => category === null || g.categoryName === category)
      .filter((g) => subCategory === null || g.subCategoryName === subCategory)
      .filter((g) => {
        if (words.length === 0) return true;
        const text = [
          g.brand,
          g.name,
          g.categoryName,
          g.subCategoryName,
          ...g.packs.map((k) => packLabel(k.packSize, k.packSizeCode, k.packCount)),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return words.every((w) => text.includes(w));
      });
  }, [groups, category, subCategory, typed]);

  // how many pack sizes the list shows now (after the filters and search), the list bar's figure (worded Items, as a godown page's)
  const shownPacks = shown.reduce((n, g) => n + g.packs.length, 0);

  const empty = lines.filter((l) => (values[l.productId] ?? "") === "").length;
  // Submit: every pack size counted, then asks first (counts can't change after). Some left: the filters and search
  // are cleared, so every one still empty shows, marked red
  // which Submit was tapped last (the head's or the one under the list): what's wrong shows under that one only;
  // under the list's until one is tapped
  const [submitFrom, setSubmitFrom] = useState<"head" | "foot">("foot");
  function askSubmit(from: "head" | "foot") {
    setSubmitFrom(from);
    setAttempt((n) => n + 1);
    setError(null);
    if (empty === 0) setConfirming(true);
    else {
      setCategory(null);
      setSubCategory(null);
      setTyped("");
    }
  }

  // Cancel: what's waiting to save is dropped, this godown's counts are wiped, it unlocks, and back to today's godowns
  async function stopCounting() {
    for (const { timer } of pending.current.values()) clearTimeout(timer);
    pending.current.clear();
    try {
      await chain.current;
      await cancelGodown({ godownId });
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
    <main className={`${PAGE} pb-16 flex flex-col gap-3 w-full`}>
      <div className="flex w-full flex-col gap-3">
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
          <>
            {/* the name, Godown or Office before it, its Main tag, its count status, then a pie of pack sizes counted and not counted;
                Submit, + Product and Reset count on the right */}
            <PageHead
              kind={tags?.type && (tags.type === "office" ? tg("office") : tg("godown"))}
              name={godown.godownName}
              tags={tags?.isMain && <span className={GODOWN_TAG}>{tg("main")}</span>}
              status={
                godown.status !== "not_started" && (
                  <CountStatus
                    status={godown.status}
                    mismatched={false}
                    lockedUntil={godown.lockedUntil}
                  />
                )
              }
              insights={
                <CountInsights
                  counted={lines.length - empty}
                  total={lines.length}
                  emptyText={t("packsProgress", { counted: lines.length - empty, total: lines.length })}
                />
              }
              actions={
                <>
                  {/* Submit, the main action (chestnut, as + Add godown on the Stock page), then + Product and Reset count */}
                  <button
                    type="button"
                    onClick={() => askSubmit("head")}
                    disabled={submitting}
                    aria-busy={submitting}
                    className={MAIN_ON_IVORY}
                  >
                    {submitting ? <Spinner /> : t("submit")}
                  </button>
                  <button type="button" onClick={() => setAdding(true)} className={QUIET_ON_IVORY}>
                    <Plus className="size-5" aria-hidden /> {t("product")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCancelling(true)}
                    disabled={!begun}
                    className={QUIET_ON_IVORY}
                  >
                    <RotateCcw className="size-4" aria-hidden />
                    {t("cancelGodown")}
                  </button>
                  {/* the one line saying what's wrong, under the buttons, when this Submit was tapped last */}
                  {submitFrom === "head" && ((attempt > 0 && empty > 0) || error) ? (
                    <div className="w-full sm:text-right">
                      {attempt > 0 && empty > 0 && (
                        <FieldMessage className="mt-0">{t("errors.countAll", { n: empty })}</FieldMessage>
                      )}
                      {error && <FieldMessage className="mt-0">{error}</FieldMessage>}
                    </div>
                  ) : null}
                </>
              }
            />

            {/* how many pack sizes are listed (as Items), then the category, its sub-category and the search, as /stock/<godown>'s */}
            <ListBar
              count={shownPacks}
              countLabel={tg("itemsLabel")}
              filters={
                <>
                  <FilterPick
                    label={tp("category")}
                    allLabel={tp("allCategories")}
                    value={category}
                    options={categories.map((c) => ({ key: c, label: titleCase(c) }))}
                    onPick={(c) => {
                      setCategory(c);
                      setSubCategory(null);
                    }}
                  />
                  {/* its sub-categories, once a category is picked */}
                  {subs.length > 0 && (
                    <FilterPick
                      label={tp("subCategory")}
                      allLabel={tp("allSubCategories")}
                      value={subCategory}
                      options={subs.map((v) => ({ key: v, label: titleCase(v) }))}
                      onPick={setSubCategory}
                    />
                  )}
                </>
              }
              search={{ label: tg("search"), value: typed, onChange: setTyped, maxLength: 100 }}
            />

            {/* the product cards on one ivory card, as /stock/<godown>'s */}
            <ul className="on-ivory grid grid-cols-2 gap-3 rounded-control sm:grid-cols-3 lg:grid-cols-5">
              {/* its products */}
              {shown.length === 0 && (
                <li className="col-span-full py-4 text-center text-sm text-chestnut/70">
                  {groups.length === 0 ? t("nothingListed") : tg("noMatch")}
                </li>
              )}
              {shown.map((g) => (
                <CountPackCard
                  place={`${tags?.type === "office" ? tg("office") : tg("godown")} ${godown.godownName}`}
                  key={g.key}
                  group={g}
                  values={values}
                  onChange={change}
                  attempt={attempt}
                  added={added}
                  onRemove={(productId, label) => setRemovingPack({ productId, label })}
                />
              ))}

              {/* + Product's popup */}
              <AddCountProducts
                open={adding}
                godownId={godownId}
                listed={new Set(godown.lines.map((l) => l.productId))}
                onClose={() => setAdding(false)}
              />
            </ul>

            {/* Submit again under the last row, on its own ivory card so it and its error read clearly: a chestnut outline
                button on the right (full width on a phone), then the one line saying what's wrong, when this Submit was tapped last */}
            <div className="on-ivory flex flex-col items-end gap-2 rounded-control bg-ivory p-4 text-chestnut">
              <button
                type="button"
                onClick={() => askSubmit("foot")}
                disabled={submitting}
                aria-busy={submitting}
                className={`${QUIET_ON_IVORY} sm:min-w-40`}
              >
                {submitting ? <Spinner /> : t("submit")}
              </button>
              {submitFrom === "foot" && attempt > 0 && empty > 0 && (
                <FieldMessage className="mt-0">{t("errors.countAll", { n: empty })}</FieldMessage>
              )}
              {submitFrom === "foot" && error && <FieldMessage className="mt-0">{error}</FieldMessage>}
            </div>
          </>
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
        busy={resuming || cancellingGodown || router.navigating}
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
        busy={cancellingGodown || router.navigating}
        onConfirm={() => void stopCounting()}
        onCancel={() => setCancelling(false)}
      />
      {/* Submit tapped with every pack size counted: All the items in … are counted, Submit or Keep making changes */}
      <ConfirmDialog
        open={confirming}
        tone="plain"
        sideBySide
        title={t("readyTitle", {
          kind: tags?.type === "office" ? tg("office") : tg("godown"),
          godown: godown?.godownName ?? "",
        })}
        body={<p>{t("readyBody")}</p>}
        confirmLabel={t("submit")}
        cancelLabel={t("readyKeep")}
        busy={submitting}
        onConfirm={() => void submitGodown()}
        onCancel={() => setConfirming(false)}
      />
    </main>
  );
}
