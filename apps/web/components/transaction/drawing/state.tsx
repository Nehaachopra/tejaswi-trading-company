"use client";

import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { createContext, useContext, useEffect, useState } from "react";

import { bankNameIn } from "~/lib/bank-names";
import { packLabel, rupees } from "~/lib/format";
import { useLeaveGuard } from "~/lib/use-leave-guard";
import { useDrawing } from "~/providers/drawing";
import { type DrawingForEdit } from "~/providers/drawing-edit";

import { indiaDay } from "../../account/balance";
import type { Pack, ProductGroup } from "../../product/products/product-tile";
import { productTitle } from "../../product/products/product-tile";
import { moveCard, useCardHistory } from "../shared/card-steps";
import { type SummaryItem } from "../shared/entry-frame";
import { earliestDay, momentOf } from "../shared/form-basics";
import { earlyKey, firstLocked, lockedPart } from "../shared/locked-godowns";
import type { GodownHold } from "../sale/state";

// the cards, in order: money or goods; then the amount with where it's taken from (money) or the products (goods);
// then the remarks, the day and Save
export type DrawingStep = "kind" | "amount" | "products" | "cart" | "details";
export type DrawingKind = "money" | "goods";

// one pack size the owner takes: how many, and how many leave each godown
export type DrawingLine = { productId: string; quantity: string; godowns: Record<string, string> };

// a line's figures, in paise: a pack's cost (weighted average, before GST), the cost of all of them, the input GST
// reversed on that, and the two together (what the drawing comes to), as the server works them out
export function lineFigures(pack: Pick<Pack, "weightedAverageCost" | "gstPercent">, quantity: number) {
  const unit = Math.round((pack.weightedAverageCost ?? 0) * 100);
  const cost = unit * quantity;
  const itc = Math.round((cost * (pack.gstPercent ?? 0)) / 100);
  return { unit, cost, itc, total: cost + itc };
}

// the godowns' parts of a line, as numbers
export const placedOf = (line: Pick<DrawingLine, "godowns">) =>
  Object.values(line.godowns).reduce((a, v) => a + (Number(v) || 0), 0);

// a saved drawing being edited (from History): it as saved, and its own save over it
export type DrawingEdit = {
  saved: DrawingForEdit;
  save: (input: Parameters<ReturnType<typeof useDrawing>["saveDrawing"]>[0]) => Promise<unknown>;
  saving: boolean;
  done: boolean;
};

// everything the drawing form holds and works out. Made once in DrawingEntry; every card reads it with useDrawingEntry()
export function useDrawingEntryState({ onDiscard, edit }: { onDiscard: () => void; edit?: DrawingEdit }) {
  // editing: the saved drawing, the form starting from its answers (money or goods stays)
  const editing = !!edit;
  const ed = edit?.saved;
  const t = useTranslations("transactions.drawing");
  const ts = useTranslations("transactions.sale");
  const tc = useTranslations("transactions.chat");
  const tpf = useTranslations("transactions.payment.form");
  const locale = useLocale();
  const router = useRouter();
  const { products, categories, stock, banks, sources: sourcesNow, loading, loadFailed, retryLoad, saveDrawing, saving: newSaving, saved: newSaved } = useDrawing();
  const creating = edit ? edit.saving : newSaving;
  const saved = edit ? edit.done : newSaved;
  // editing money drawn: cash or the account it came out of as it was before it, its own amount back in it
  const sources =
    ed?.kind === "money" && sourcesNow
      ? {
          ...sourcesNow,
          cash: sourcesNow.cash !== null && ed.bankDetailsId === null ? Math.round((sourcesNow.cash + ed.amount) * 100) / 100 : sourcesNow.cash,
          banks: sourcesNow.banks.map((b) =>
            b.id === ed.bankDetailsId && b.available !== null ? { ...b, available: Math.round((b.available + ed.amount) * 100) / 100 } : b,
          ),
        }
      : sourcesNow;
  // editing goods drawn: how many of each pack size it took from each godown (they count as still free)
  const own = new Map<string, Map<string, number>>();
  for (const l of ed?.lines ?? []) own.set(l.productId, new Map(l.godowns.map((g) => [g.godownId, g.quantity])));
  const ownOf = (productId: string) => [...(own.get(productId)?.values() ?? [])].reduce((a, q) => a + q, 0);

  // the answers: money or goods; money's amount and where it's taken from ("cash" or a bank account's id); goods' cart;
  // then the day and the remarks
  const [kind, setKind] = useState<DrawingKind | null>(ed?.kind ?? null);
  const [amount, setAmount] = useState(ed?.kind === "money" ? String(ed.amount) : "");
  const [from, setFrom] = useState<string | null>(ed?.kind === "money" ? (ed.bankDetailsId ?? "cash") : null);
  const [capped, setCapped] = useState<number | null>(null);
  const [lines, setLines] = useState<DrawingLine[]>(() =>
    (ed?.lines ?? []).map((l) => ({
      productId: l.productId,
      quantity: String(l.godowns.reduce((a, g) => a + g.quantity, 0)),
      godowns: Object.fromEntries(l.godowns.map((g) => [g.godownId, String(g.quantity)])),
    })),
  );
  const [day, setDay] = useState(() => (ed ? indiaDay(ed.dateTime) : indiaDay(new Date())));
  // the days it can be dated: an edit within its own month; a new one today or before
  const dayMin = ed?.dayMin ?? earliestDay(true) ?? "";
  const dayMax = ed?.dayMax ?? indiaDay(new Date());
  const [remarks, setRemarks] = useState(ed?.remarks ?? "");
  // money drawn: its cheque, UPI or cash voucher number
  const [reference, setReference] = useState(ed?.referenceNumber ?? "");
  // made when the form opens: a second save with it (a retry after the connection dropped) gets the first one's result
  const [saveKey] = useState(() => crypto.randomUUID());
  const [saveError, setSaveError] = useState<string | null>(null);
  // Next or Save was tapped with something missing: what's missing shows in red
  const [tried, setTried] = useState(false);
  useEffect(() => setTried(false), [kind, amount, from, lines]);

  // money: what cash and each bank account hold today (the most that can be taken from each)
  const value = Number(amount) || 0;
  const heldIn = (id: string | null) =>
    id === null ? null : id === "cash" ? (sources?.cash ?? null) : (sources?.banks.find((b) => b.id === id)?.available ?? null);
  const most = heldIn(from);
  // the place picked after the amount, holding less: the amount is cut to what it holds, with the warning
  useEffect(() => {
    if (most === null || value <= most) return;
    setAmount(String(most));
    setCapped(most);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the place (and so the most) changes
  }, [from, most]);
  const fromName = (id: string | null) => {
    if (id === "cash") return tc("cash");
    const b = banks?.find((x) => x.id === id);
    return b ? `${bankNameIn(b.bankName, locale)} ••${b.last4}` : null;
  };

  // goods: each pack size with its product, to find a line's name, photo, cost and GST %
  const packs = new Map<string, { group: ProductGroup; pack: Pack }>();
  for (const group of products ?? []) for (const pack of group.packs) packs.set(pack.productId, { group, pack });
  const packOf = (id: string) => packs.get(id) ?? null;
  const nameOf = (id: string) => {
    const p = packOf(id);
    return p ? `${productTitle(p.group)} ${packLabel(p.pack.packSize, p.pack.packSizeCode, p.pack.packCount)}` : "";
  };
  // the godowns holding each pack size, from what each godown holds
  // (an edit: what it took from each godown counts as still there, a godown it emptied too)
  const holds = new Map<string, GodownHold[]>();
  for (const g of stock ?? []) {
    const seen = new Set<string>();
    for (const product of g.products)
      for (const p of product.packs) {
        const quantity = p.quantity + (own.get(p.productId)?.get(g.godownId) ?? 0);
        seen.add(p.productId);
        if (quantity > 0)
          holds.set(p.productId, [...(holds.get(p.productId) ?? []), { godownId: g.godownId, name: g.godownName, held: quantity, counting: g.beingCounted, countingBy: g.countingBy, office: g.type === "office" }]);
      }
    for (const [productId, godowns] of own) {
      const quantity = godowns.get(g.godownId) ?? 0;
      if (!seen.has(productId) && quantity > 0)
        holds.set(productId, [...(holds.get(productId) ?? []), { godownId: g.godownId, name: g.godownName, held: quantity, counting: g.beingCounted, countingBy: g.countingBy, office: g.type === "office" }]);
    }
  }
  const godownsOf = (productId: string) => holds.get(productId) ?? [];
  // a pack size can be taken once it has free stock, a cost and a GST % (the server values it at cost)
  // (never past what's free of its sub-category and pack size, every brand together, less what the cart's other brands
  // take: the rest is held by orders that name no brand)
  const freeOf = (p: Pack) => {
    const mine = packOf(p.productId);
    const alike = (id: string) => {
      const x = packOf(id);
      return (
        !!x &&
        !!mine &&
        x.group.subCategoryId === mine.group.subCategoryId &&
        x.pack.packSize === mine.pack.packSize &&
        x.pack.packSizeCode === mine.pack.packSizeCode &&
        x.pack.packCount === mine.pack.packCount
      );
    };
    const back = [...own.keys()].filter(alike).reduce((a, id) => a + ownOf(id), 0);
    const others = lines.filter((l) => l.productId !== p.productId && alike(l.productId)).reduce((a, l) => a + (Number(l.quantity) || 0), 0);
    return Math.max(0, Math.min(p.unreservedQuantity + ownOf(p.productId), p.sizeFree + back - others));
  };
  const takeable = (p: Pack) => freeOf(p) > 0 && p.weightedAverageCost != null && p.gstPercent != null;
  // the cart, worked out
  const figures = lines.map((l) => {
    const p = packOf(l.productId)?.pack;
    return p ? lineFigures(p, Number(l.quantity) || 0) : { unit: 0, cost: 0, itc: 0, total: 0 };
  });
  const goodsTotal = figures.reduce((a, f) => a + f.total, 0) / 100;
  // the line card open over the page: the pack size being added or changed
  const [cardFor, setCardFor] = useState<string | null>(null);
  // packs said to have left a godown before its count began (pack size | godown), and the card that opens asking it
  const [early, setEarly] = useState<Set<string>>(() => new Set());
  const markEarly = (productId: string, godownId: string) => setEarly((was) => new Set(was).add(earlyKey(productId, godownId)));
  const isEarly = (productId: string, godownId: string) => early.has(earlyKey(productId, godownId));
  const [askFor, setAskFor] = useState<string | null>(null);
  const putLine = (line: DrawingLine) =>
    setLines((all) => (all.some((l) => l.productId === line.productId) ? all.map((l) => (l.productId === line.productId ? line : l)) : [...all, line]));
  const removeLine = (productId: string) => setLines((all) => all.filter((l) => l.productId !== productId));

  // what it comes to: money's amount, or the goods' cost and GST reversed
  const total = kind === "goods" ? goodsTotal : value;

  // the cards for the kind picked
  // (goods: the products, then the cart, as a sale's)
  // (an edit: money or goods stays, so no kind card)
  const steps: DrawingStep[] = [
    ...(editing ? [] : (["kind"] as DrawingStep[])),
    ...(kind === "goods" ? (["products", "cart"] as DrawingStep[]) : (["amount"] as DrawingStep[])),
    "details",
  ];
  // an item in the cart with packs placed in a godown being counted now: Next stops and names it (opening it resets it)
  const locked = firstLocked(lines.map((l) => ({ id: l.productId, name: nameOf(l.productId), spot: lockedPart(l.godowns, godownsOf(l.productId), (g) => isEarly(l.productId, g)) })));
  const linesOk = !locked && lines.length > 0 && lines.every((l) => (Number(l.quantity) || 0) >= 1 && placedOf(l) === Number(l.quantity));
  const complete: Record<DrawingStep, boolean> = {
    kind: kind !== null,
    amount: value > 0 && from !== null && (most === null || value <= most),
    // the products stage moves on once something is in the cart; the cart once every line is whole
    products: lines.length > 0,
    cart: linesOk,
    details: day !== "",
  };
  // an edit opens on its money's Amount, or its goods' Cart
  const firstStep: DrawingStep = !ed ? "kind" : ed.kind === "goods" ? "cart" : "amount";
  const [at, setAt] = useState<DrawingStep>(firstStep);
  const current = steps.includes(at) ? at : steps[0]!;
  const index = steps.indexOf(current);
  const firstOpen = steps.findIndex((s) => !complete[s]);
  const ready = firstOpen === -1;
  // (a card the form doesn't show, an edit's money or goods, is only read)
  const reachable = (s: DrawingStep) => steps.includes(s) && steps.indexOf(s) <= (ready ? steps.length - 1 : firstOpen);
  // phones: the summary folded into a bar above the card
  const [summaryOpen, setSummaryOpen] = useState(false);

  // the Amount card opens with its field ready to type in
  useEffect(() => {
    if (current === "amount") document.getElementById("amount-field")?.focus({ preventScroll: true });
  }, [current]);

  // the phone's Back goes to the card before
  const remember = useCardHistory<DrawingStep>(firstStep, (card) => {
    moveCard(() => {
      setTried(false);
      setAt(card);
    }, true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
  function show(step: DrawingStep) {
    moveCard(
      () => {
        setTried(false);
        setAt(step);
      },
      steps.indexOf(step) < index,
    );
    remember(step);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  // a kind picked: on to its next card by itself (a chip-only card)
  function pickKind(k: DrawingKind) {
    setKind(k);
    moveCard(() => {
      setTried(false);
      setAt(k === "goods" ? "products" : "amount");
    });
    remember(k === "goods" ? "products" : "amount");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // something missing: show it in red and put the cursor on its first field
  function guide() {
    setTried(true);
    setTimeout(() => document.querySelector<HTMLElement>('main section [aria-invalid="true"]')?.focus(), 50);
  }
  // an item in the cart with packs in a godown being counted now: its card opens (on the cart's stage), which resets
  // it and says why. True when it did
  function openLocked() {
    if (!locked) return false;
    if (!(current === "products" || current === "cart")) setAt("cart");
    setCardFor(locked.id);
    setAskFor(locked.id);
    return true;
  }
  async function next() {
    if (!complete[current]) {
      // (the cart's stage stopped by an item in a godown being counted: its card opens instead)
      if ((current === "products" || current === "cart") && openLocked()) return;
      return guide();
    }
    // an edit changing the money: asked before going on to Details
    if (editing && current === "amount" && !(await confirmMoney())) return;
    show(steps[index + 1]!);
  }

  const stepName = (s: DrawingStep) => t(`steps.${s}`);
  const missingOf = () =>
    current === "kind"
      ? t("missing.kind")
      : current === "amount"
        ? t(value === 0 ? "missing.amount" : "missing.from")
        : current === "products" || current === "cart"
          ? locked && lines.length > 0
            ? ts("countingInCart", { product: locked.name, godown: locked.spot.name, kind: locked.spot.office ? "office" : "godown" })
            : t("missing.products")
          : tc("q.date");

  // what's answered so far, a line each, for the summary
  const summary: SummaryItem<DrawingStep>[] = [
    // (an edit: shown, never changed)
    { key: "kind", step: "kind", heading: stepName("kind"), value: kind ? t(`kinds.${kind}`) : null },
    ...(kind === "goods"
      ? [
          {
            key: "products",
            step: "cart" as const,
            heading: stepName("products"),
            // each item: its name with ×quantity beside it (muted), its cost and GST reversed at the end
            value: lines.flatMap((l, i) =>
              packOf(l.productId)
                ? [{ name: nameOf(l.productId), middle: `×${(Number(l.quantity) || 0).toLocaleString("en-IN")}`, amount: rupees(figures[i]!.total / 100) }]
                : [],
            ),
          },
        ]
      : [
          {
            key: "amount",
            step: "amount" as const,
            heading: t("takenFrom"),
            value: ((n: string | null) => (n && value > 0 ? { name: n, amount: rupees(value) } : null))(fromName(from)),
          },
        ]),
    {
      key: "details",
      step: "details",
      heading: stepName("details"),
      value: ((lines) => (lines.length > 0 ? lines : null))(
        [kind === "money" ? reference.trim() : "", remarks.trim()].filter((v) => v !== ""),
      ),
    },
  ];

  // leaving with something entered asks first (not after a save, which goes on to its own page)
  // (an edit: once anything differs from how it opened)
  const editKey = JSON.stringify([day, value, from, lines, reference.trim(), remarks.trim()]);
  const [openedKey] = useState(editKey);
  const { dialog: leaveDialog } = useLeaveGuard(
    !saved && (editing ? editKey !== openedKey : kind !== null || value > 0 || lines.length > 0 || remarks !== ""),
    onDiscard,
  );
  // an edit changing money drawn (the amount, or where it came out of): asked on the Amount card's Next, with what
  // changes; Save asks again only if they've changed since
  const moneyChanges =
    ed?.kind === "money"
      ? [
          ...(value !== ed.amount ? [{ key: "amount", label: tc("q.amount"), old: rupees(ed.amount), now: rupees(value) }] : []),
          ...(from !== (ed.bankDetailsId ?? "cash")
            ? [{ key: "account", label: t("takenFrom"), old: fromName(ed.bankDetailsId ?? "cash") ?? "", now: fromName(from) ?? "" }]
            : []),
        ]
      : [];
  const changesKey = JSON.stringify(moneyChanges);
  const [okKey, setOkKey] = useState<string | null>(null);
  const [askingMoney, setAskingMoney] = useState<((go: boolean) => void) | null>(null);
  function confirmMoney() {
    if (moneyChanges.length === 0 || okKey === changesKey) return Promise.resolve(true);
    return new Promise<boolean>((answer) =>
      setAskingMoney(() => (go: boolean) => {
        setAskingMoney(null);
        if (go) setOkKey(changesKey);
        answer(go);
      }),
    );
  }

  // Save tapped and still working: the button says so and can't be tapped again
  const [saving, setSaving] = useState(false);
  async function save() {
    if (!ready) {
      if (openLocked()) return;
      setAt(steps[firstOpen]!);
      return guide();
    }
    if (editing && !(await confirmMoney())) return;
    setSaving(true);
    setSaveError(null);
    try {
      const common = { saveKey, dateTime: momentOf(day), remarks };
      const input: Parameters<typeof saveDrawing>[0] =
        kind === "goods"
          ? {
              ...common,
              kind: "goods",
              lines: lines.map((l) => ({
                productId: l.productId,
                godowns: Object.entries(l.godowns)
                  .filter(([, v]) => (Number(v) || 0) > 0)
                  .map(([godownId, v]) => ({ godownId, quantity: Number(v), beforeCount: isEarly(l.productId, godownId) })),
              })),
            }
          : {
              ...common,
              kind: "money",
              amount: value,
              bankDetailsId: from === "cash" ? null : from,
              referenceNumber: reference.trim() || null,
            };
      // an edit: saved over it, then on to Edit successful (or back to its page, nothing changed)
      if (edit) return void (await edit.save(input));
      const d = await saveDrawing(input);
      // on to its own page; replace, so going back doesn't land on the filled form
      router.replace(`/transaction/drawing/${d.transactionId}`);
    } catch (err) {
      setSaving(false);
      const code = (err as { data?: { code?: string } })?.data?.code;
      setSaveError(
        code === undefined
          ? tc("saveErrors.network")
          : code === "TOO_MANY_REQUESTS"
            ? tc("saveErrors.busy")
            : code === "PRECONDITION_FAILED"
              ? kind === "money"
                ? t("errors.cash")
                : ((err as { message?: string }).message ?? t("errors.failed"))
              : code === "BAD_REQUEST"
                ? tc("saveErrors.check")
                : t("errors.failed"),
      );
    }
  }

  return {
    editing,
    dayMin,
    dayMax,
    moneyChanges,
    askingMoney,
    // an edit: the amount money drawn was saved with
    originalAmount: ed?.kind === "money" ? ed.amount : null,
    t,
    ts,
    tc,
    tpf,
    locale,
    loading,
    loadFailed,
    retryLoad,
    products: products ?? [],
    categories: categories ?? [],
    banks,
    sources,
    creating,
    kind,
    pickKind,
    amount,
    setAmount,
    from,
    setFrom,
    capped,
    setCapped,
    capText: capped === null ? null : t("capOnly", { amount: rupees(capped) }),
    value,
    most,
    heldIn,
    lines,
    figures,
    goodsTotal,
    putLine,
    removeLine,
    cardFor,
    isEarly,
    markEarly,
    askFor,
    setAskFor,
    setCardFor,
    packOf,
    godownsOf,
    freeOf,
    takeable,
    day,
    setDay,
    remarks,
    setRemarks,
    reference,
    setReference,
    saveError,
    tried,
    total,
    complete,
    steps,
    current,
    index,
    reachable,
    summaryOpen,
    setSummaryOpen,
    stepName,
    missingOf,
    summary,
    leaveDialog,
    show,
    next,
    saving,
    save,
  };
}

export type DrawingEntryState = ReturnType<typeof useDrawingEntryState>;

const DrawingEntryContext = createContext<DrawingEntryState | null>(null);
export const DrawingEntryProvider = DrawingEntryContext.Provider;

export function useDrawingEntry() {
  const value = useContext(DrawingEntryContext);
  if (!value) throw new Error("useDrawingEntry is used outside DrawingEntryProvider");
  return value;
}
