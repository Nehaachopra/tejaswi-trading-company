"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { createContext, useContext, useEffect, useState } from "react";

import { parseAmount } from "~/lib/price";
import { useLeaveGuard } from "~/lib/use-leave-guard";
import { usePurchaseOrderData } from "~/providers/purchase-order";

import { type Pickable } from "../pickers/ledger-picker";
import { usePhoneMatches } from "../pickers/party-finder";
import { lineFigures } from "../order/new/state";
import { moveCard, useCardHistory } from "../shared/card-steps";
import { type Catalog, packKeyLabel, packParts, type RowPick, useCatalog } from "./catalog";
import { type FixedRow, type SaleOrderEditSeed, seedRows } from "./edit-seed";
import { useCancelOrder } from "~/providers/orders";

// the two stages: the rows of what's ordered, then who it's for (and Save)
export type SaleOrderStep = "products" | "party";
const STEPS: SaleOrderStep[] = ["products", "party"];

// one row as typed: its picks, the price with GST (`priceTyped` once the user typed it: never filled again) and how many
export type OrderRow = RowPick & {
  key: string;
  priceGst: string;
  priceTyped: boolean;
  quantity: string;
  // Edit: a row already on the order (its picks fixed); none for a row added now
  fixed: FixedRow | null;
};

const newRow = (): OrderRow => ({
  key: crypto.randomUUID(),
  categoryId: null,
  subCategoryId: null,
  groupKey: null,
  pack: null,
  priceGst: "",
  priceTyped: false,
  quantity: "",
  fixed: null,
});

// a phone as a mobile number: 10 digits, 6 to 9 first
const mobileOk = (phone: string) => /^[6-9]\d{9}$/.test(phone);

// everything the sale order form holds and works out. Made once in SaleOrderForm; every part reads it with
// useSaleOrder()
export function useSaleOrderState({ onDiscard, edit = null }: { onDiscard: () => void; edit?: SaleOrderEditSeed | null }) {
  const t = useTranslations("orders");
  const router = useRouter();
  const {
    products,
    loading,
    loadFailed,
    retryLoad,
    saveSaleOrder,
    updateSaleOrder,
    saving: creating,
    saved,
  } = usePurchaseOrderData();
  const catalog: Catalog = useCatalog(products ?? []);

  // the rows (one to start with, open; Edit: the order's rows still waiting, all folded), and which one is open
  const [seeded] = useState<OrderRow[] | null>(() => (edit ? seedRows(edit, products ?? []) : null));
  const [rows, setRows] = useState<OrderRow[]>(() => seeded ?? [newRow()]);
  const [openKey, setOpenKey] = useState<string | null>(() => (edit ? null : rows[0]!.key));
  // Edit, live: a sale dispatching from this order while it's open. A row not typed in shows what's left now (gone once
  // nothing is); a typed row keeps its number, with a warning of how many went out just now
  const liveLines = edit?.lines;
  useEffect(() => {
    if (!liveLines) return;
    setRows((all) =>
      all.flatMap((r) => {
        const l = r.fixed && liveLines.find((x) => x.id === r.fixed!.lineId);
        if (!r.fixed || !l) return [r];
        const gone = Math.max(0, l.moved - r.fixed.moved);
        if (gone === r.fixed.gone) return [r];
        const fixed = { ...r.fixed, gone, held: l.held ?? 0 };
        const typed = r.quantity !== String(r.fixed.left - r.fixed.gone);
        if (typed) return [{ ...r, fixed }];
        const left = r.fixed.left - gone;
        return left > 0 ? [{ ...r, quantity: String(left), fixed }] : [];
      }),
    );
  }, [liveLines]);
  // a typed row's warning: how many of what was left went out just now (none on a row not typed in, or nothing new)
  const justGone = (r: OrderRow) =>
    r.fixed && r.fixed.gone > 0 && r.quantity !== String(r.fixed.left - r.fixed.gone) ? r.fixed : null;
  // who it's for: the phone, the name, and one of ours used (Use them) when the phone is theirs
  const [phone, setPhoneRaw] = useState("");
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<Pickable | null>(null);
  // made when the form opens: a second save with it (a retry) gets the first one's result
  const [saveKey] = useState(() => crypto.randomUUID());
  const [saveError, setSaveError] = useState<string | null>(null);
  // Next or Save was tapped with something missing: what's missing shows in red
  const [tried, setTried] = useState(false);

  // a changed phone lets go of the one of ours used with the old one
  const setPhone = (v: string) => {
    if (v !== phone) setPicked(null);
    setPhoneRaw(v);
  };
  // a phone one of ours already has: shown with Use them / Change phone, the name hidden until then
  const matches = usePhoneMatches(phone, "customer");
  const match = !picked && matches.length > 0 ? matches[0]! : null;

  // each row's Current (price, how many are free, GST %) and its figures, in paise. A row already on the order keeps
  // its GST % as when ordered, and what it holds back counts as free for it
  const currents = rows.map((r) => {
    const c = catalog.current(r);
    if (!r.fixed) return c;
    const price = c?.low ?? (parseAmount(r.priceGst) ?? 0);
    return {
      low: c?.low ?? price,
      high: c?.high ?? price,
      free: (c?.free ?? 0) + r.fixed.held,
      gst: r.fixed.gstRate,
      productId: r.fixed.productId,
      cost: c?.cost ?? null,
    };
  });
  const figures = rows.map((r, i) => {
    const c = currents[i];
    if (!c || c.gst === null) return { rate: 0, value: 0, tax: 0, total: 0 };
    return lineFigures(
      {
        productId: "",
        unitGst: "",
        price: "",
        priceGst: r.priceGst,
        from: "priceGst",
        quantity: r.quantity,
      },
      1,
      c.gst,
    );
  });
  // the order's amount: the rows' value with GST, rounded to the rupee, as the server works it out (no discount on a
  // sale order)
  const totalPaise = Math.round(figures.reduce((a, f) => a + f.value + f.tax, 0) / 100) * 100;
  const total = totalPaise / 100;
  // the price is optional: a row with none (blank or 0) is settled when it's sold. While any row has none the order
  // shows only its items, no amount (an amount of some rows would mislead)
  // (a row of any brand has no price: brands differ)
  const anyBrand = (r: OrderRow) => (r.fixed ? r.fixed.productId === null : r.groupKey === null);
  const unpriced = (r: OrderRow) => anyBrand(r) || (parseAmount(r.priceGst) ?? 0) <= 0;
  // a row's names as shown: an order's row as it was ordered, a new one from its picks
  const namesOf = (r: OrderRow) =>
    r.fixed?.names ?? {
      category: catalog.categoryName(r.categoryId),
      sub: catalog.subCategoryName(r.categoryId, r.subCategoryId),
      brand: catalog.brandName(r.subCategoryId, r.groupKey),
      pack: r.pack ? packKeyLabel(r.pack) : "",
    };
  const itemsOnly = rows.some(unpriced);

  // what's wrong with a row, field by field (shown once Next was tapped): each pick, the price, the quantity; brands
  // that differ in GST (any brand can't be ordered then); the same pack size twice
  // (the same product, or the same pack size of any brand)
  const rowKey = (r: OrderRow, i: number) =>
    r.fixed?.sameKey ?? (currents[i]?.productId ? `p:${currents[i]!.productId}` : `${r.subCategoryId}|any|${r.pack}`);
  function problemsOf(r: OrderRow, i: number) {
    const c = currents[i];
    const qty = Number(r.quantity) || 0;
    const fixed = r.fixed !== null;
    return {
      category: !fixed && r.categoryId === null,
      subCategory: !fixed && r.subCategoryId === null,
      pack: !fixed && r.pack === null,
      quantity: qty < 1,
      gst: !fixed && c != null && c.gst === null,
      twice: (fixed || r.pack !== null) && rows.findIndex((o, j) => rowKey(o, j) === rowKey(r, i)) !== i,
    };
  }
  const problems = rows.map(problemsOf);
  const rowOk = (i: number) => !Object.values(problems[i]!).some(Boolean);

  // change a row's picks: a pick clears every pick under it (and the price, which was for the old pack size); the price
  // with GST fills in when the row has one price (a brand, or every brand at the same price), until it's typed; a lone
  // sub-category, brand or pack size is picked by itself
  function pick(key: string, patch: Partial<RowPick>) {
    setRows((all) =>
      all.map((r) => {
        if (r.key !== key) return r;
        let next: OrderRow = { ...r, ...patch };
        if ("categoryId" in patch)
          next = { ...next, subCategoryId: null, groupKey: null, pack: null };
        if ("subCategoryId" in patch) next = { ...next, groupKey: null, pack: null };
        if ("groupKey" in patch) next = { ...next, pack: null };
        // only one sub-category, brand or pack size to choose from: picked by itself, so the next row shows (a brand only
        // when the user didn't just pick Any brand)
        if (next.categoryId && !next.subCategoryId) {
          const subs = catalog.subCategories(next.categoryId);
          if (subs.length === 1) next.subCategoryId = subs[0]!.id;
        }
        if (next.subCategoryId && next.groupKey === null && !("groupKey" in patch)) {
          const brands = catalog.brands(next.subCategoryId);
          if (brands.length === 1) next.groupKey = brands[0]!.id;
        }
        if (next.subCategoryId && !next.pack) {
          const packs = catalog.packs(next);
          if (packs.length === 1) next.pack = packs[0]!.id;
        }
        next = { ...next, priceGst: "", priceTyped: false };
        // (any brand: no price)
        const c = catalog.current(next);
        // (a row already on the order isn't picked again)
        if (r.fixed) return r;
        if (c && next.groupKey !== null) next.priceGst = String(c.low);
        return next;
      }),
    );
  }
  const setPrice = (key: string, v: string) =>
    setRows((all) => all.map((r) => (r.key === key ? { ...r, priceGst: v, priceTyped: true } : r)));
  const setQuantity = (key: string, v: string) =>
    setRows((all) => all.map((r) => (r.key === key ? { ...r, quantity: v } : r)));

  // a row ordered at more than twice what's free: asked about (Go back / Yes, order) before it folds or the stage moves
  // on; a yes holds for that quantity only
  const [bigOk, setBigOk] = useState<Record<string, string>>({});
  const tooMany = (r: OrderRow, i: number) => {
    const c = currents[i];
    return c != null && (Number(r.quantity) || 0) > 2 * c.free && bigOk[r.key] !== r.quantity;
  };
  const [asking, setAsking] = useState<{ keys: string[]; then: () => void } | null>(null);
  // the rows asked about: each with its category, sub-category and pack size, the quantity and how many are free
  const askingRows = (asking?.keys ?? []).map((key) => {
    const i = rows.findIndex((r) => r.key === key);
    const r = rows[i]!;
    return {
      key,
      category: catalog.categoryName(r.categoryId),
      sub: catalog.subCategoryName(r.categoryId, r.subCategoryId),
      pack: r.pack ? packKeyLabel(r.pack) : "",
      quantity: Number(r.quantity) || 0,
      free: currents[i]?.free ?? 0,
    };
  });
  // a price below what a pack costs us (a brand picked): asked about (No / Yes) before it folds or the stage moves on,
  // as a sale's product details card asks; a yes holds for that price only
  const [lossOk, setLossOk] = useState<Record<string, string>>({});
  const belowCost = (r: OrderRow, i: number, accepted: string[] = []) => {
    const c = currents[i];
    return (
      c?.cost != null &&
      !unpriced(r) &&
      figures[i]!.rate < Math.round(c.cost * 100) &&
      lossOk[r.key] !== r.priceGst &&
      !accepted.includes(r.key)
    );
  };
  const [askingLoss, setAskingLoss] = useState<{ key: string; then: (accepted: string) => void } | null>(null);
  // the row asked about: its price with GST and a pack's cost with GST
  const lossRow = (() => {
    const i = rows.findIndex((r) => r.key === askingLoss?.key);
    if (i === -1) return null;
    const c = currents[i]!;
    const price = parseAmount(rows[i]!.priceGst) ?? 0;
    const cost = Math.round((c.cost ?? 0) * (100 + (c.gst ?? 0))) / 100;
    return { price, cost };
  })();
  function answerLoss(yes: boolean) {
    if (!askingLoss) return;
    const key = askingLoss.key;
    if (yes) {
      setLossOk((all) => ({ ...all, [key]: rows.find((r) => r.key === key)!.priceGst }));
      askingLoss.then(key);
    } else setOpenKey(key);
    setAskingLoss(null);
  }
  // go on, or first ask about the rows (of `keys`) priced below cost (one at a time), then those ordered at more than
  // twice what's free
  function checkRows(keys: string[], then: () => void, accepted: string[] = []) {
    const low = rows.find((r, i) => keys.includes(r.key) && belowCost(r, i, accepted));
    if (low) return setAskingLoss({ key: low.key, then: (k) => checkRows(keys, then, [...accepted, k]) });
    unlessTooMany(keys, then);
  }
  // go on, or first ask about the rows (of `keys`) ordered at more than twice what's free
  function unlessTooMany(keys: string[], then: () => void) {
    const big = rows.filter((r, i) => keys.includes(r.key) && tooMany(r, i)).map((r) => r.key);
    if (big.length === 0) return then();
    setAsking({ keys: big, then });
  }
  function answerTooMany(yes: boolean) {
    if (!asking) return;
    if (yes) {
      setBigOk((all) => ({
        ...all,
        ...Object.fromEntries(asking.keys.map((k) => [k, rows.find((r) => r.key === k)!.quantity])),
      }));
      asking.then();
    } else setOpenKey(asking.keys[0]!);
    setAsking(null);
  }

  // + Product: the open row must be whole first (else it shows what's missing); then it folds and a new one opens
  const [rowTried, setRowTried] = useState<string | null>(null);
  function addRow() {
    const i = rows.findIndex((r) => r.key === openKey);
    if (i !== -1 && !rowOk(i)) return setRowTried(openKey);
    checkRows(openKey ? [openKey] : [], openNewRow);
  }
  function openNewRow() {
    const row = newRow();
    setRows((all) => [...all, row]);
    setOpenKey(row.key);
    setRowTried(null);
  }
  // the up arrow: the open row folds once it's whole (else it shows what's missing), after the same questions as
  // + Product (a price below cost, far more than is free)
  function foldRow(key: string) {
    const i = rows.findIndex((r) => r.key === key);
    if (i !== -1 && !rowOk(i)) return setRowTried(key);
    checkRows([key], () => {
      setOpenKey(null);
      setRowTried(null);
    });
  }
  // a folded row opened (the open one folds)
  const openRow = (key: string) => {
    setOpenKey(key);
    setRowTried(null);
  };
  // the bin: the row goes (the last one gives way to an empty one; in Edit none may be left: Save then asks whether to
  // cancel the order)
  function removeRow(key: string) {
    const left = rows.filter((r) => r.key !== key);
    const next = left.length > 0 || edit ? left : [newRow()];
    setRows(next);
    if (openKey === key) setOpenKey(left.length > 0 ? null : next[0]!.key);
  }

  // when each stage is filled in
  const complete: Record<SaleOrderStep, boolean> = {
    products: rows.length > 0 && rows.every((_, i) => rowOk(i)),
    party: picked !== null || (mobileOk(phone) && name.trim() !== "" && !match),
  };
  const [at, setAt] = useState<SaleOrderStep>("products");
  // Edit has the Products stage only (the customer stays)
  const steps: SaleOrderStep[] = edit ? ["products"] : STEPS;
  const index = steps.indexOf(at);
  const reachable = (s: SaleOrderStep) =>
    s === "products" || (complete.products && !rows.some(tooMany) && !rows.some((r, i) => belowCost(r, i)));
  // phones: the summary folded into a bar above the card
  const [summaryOpen, setSummaryOpen] = useState(false);

  // the phone's Back goes to the stage before
  const remember = useCardHistory<SaleOrderStep>("products", (card) => {
    moveCard(() => {
      setTried(false);
      setAt(card);
    }, true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
  function show(step: SaleOrderStep) {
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

  // something missing: shown in red (the first row with a problem opens), the cursor on its first field
  function guide() {
    setTried(true);
    if (at === "products") {
      const bad = rows.findIndex((_, i) => !rowOk(i));
      if (bad !== -1) {
        setOpenKey(rows[bad]!.key);
        setRowTried(rows[bad]!.key);
      }
    }
    setTimeout(
      () => document.querySelector<HTMLElement>('main section [aria-invalid="true"]')?.focus(),
      50,
    );
  }
  function next() {
    if (!complete[at]) return guide();
    const then = () => show(steps[index + 1]!);
    if (at === "products")
      checkRows(
        rows.map((r) => r.key),
        then,
      );
    else then();
  }

  const stepName = (s: SaleOrderStep) => t(`steps.${s}`);
  // what the stage still needs, once Next or Save was tapped
  const missingOf = (s: SaleOrderStep) =>
    s === "products"
      ? problems.some((p) => p.gst)
        ? t("rows.gstDiffers")
        : problems.some((p) => p.twice)
          ? t("rows.twice")
          : t("rows.missing")
      : t("missing.party");

  // leaving with something entered asks first (not after a save, which goes on to its own page)
  // (Edit: anything changed from the order)
  const shape = (list: OrderRow[]) => JSON.stringify(list.map((r) => [r.key, r.pack, r.groupKey, r.priceGst, r.quantity]));
  const dirty = seeded
    ? shape(rows) !== shape(seeded)
    : rows.some((r) => r.categoryId !== null) || phone !== "" || name !== "";
  const { dialog: leaveDialog } = useLeaveGuard(!saved && dirty, onDiscard);

  // why a save failed, as said under Save
  function errorOf(err: unknown) {
    const code = (err as { data?: { code?: string } })?.data?.code;
    return t(
      code === undefined
        ? "errors.network"
        : code === "TOO_MANY_REQUESTS"
          ? "errors.busy"
          : code === "BAD_REQUEST"
            ? "errors.check"
            : code === "NOT_FOUND" || code === "PRECONDITION_FAILED"
              ? "errors.gone"
              : "errors.failed",
    );
  }

  // Save tapped and still working: the button says so and can't be tapped again
  const [saving, setSaving] = useState(false);
  async function save() {
    if (edit) return saveEdit();
    if (!complete.products) {
      show("products");
      return guide();
    }
    if (!complete.party) return guide();
    setSaving(true);
    setSaveError(null);
    // each row: the product (a brand picked), or open (the sub-category and pack size, the brand picked when it's sold)
    const lines = rows.map((r, i) => {
      const c = currents[i]!;
      return {
        productId: c.productId,
        open: c.productId ? null : { subCategoryId: r.subCategoryId!, ...packParts(r.pack!) },
        quantity: Number(r.quantity),
        rateBeforeGst: unpriced(r) ? null : figures[i]!.rate / 100,
        discount: 0,
      };
    });
    try {
      const order = await saveSaleOrder({
        saveKey,
        partyId: picked?.referenceId ?? null,
        customer: picked ? null : { name: name.trim(), phone, address: null },
        expectedDeliveryDate: null,
        lines,
        remarks: null,
      });
      // on to its own page; replace, so going back doesn't land on the filled form
      router.replace(`/transaction/order/sale/${order.id}`);
    } catch (err) {
      setSaving(false);
      setSaveError(errorOf(err));
    }
  }

  // Edit's Save: no rows left asks whether to cancel the order; else the rows must be whole, then a price below cost
  // or a quantity far over what's free is asked about, then it's saved over the order and back to its page
  const [askCancel, setAskCancel] = useState(false);
  const cancelOrder = useCancelOrder("sale", edit?.id ?? "");
  const orderPage = () => router.replace(`/order/sale/${edit!.id}`);
  function saveEdit() {
    if (rows.length === 0) return setAskCancel(true);
    if (!complete.products) return guide();
    checkRows(
      rows.map((r) => r.key),
      () => void sendEdit(),
    );
  }
  async function sendEdit() {
    setSaving(true);
    setSaveError(null);
    // a row already on the order: its id, how many are still to go out and its price; a new one as when made
    const lines = rows.map((r, i) => {
      const rateBeforeGst = unpriced(r) ? null : figures[i]!.rate / 100;
      const quantity = Number(r.quantity);
      if (r.fixed) return { lineId: r.fixed.lineId, quantity, rateBeforeGst };
      const c = currents[i]!;
      return {
        productId: c.productId,
        open: c.productId ? null : { subCategoryId: r.subCategoryId!, ...packParts(r.pack!) },
        quantity,
        rateBeforeGst,
      };
    });
    try {
      await updateSaleOrder({ id: edit!.id, lines });
      orderPage();
    } catch (err) {
      setSaving(false);
      setSaveError(errorOf(err));
    }
  }
  // Yes to cancelling: the order is cancelled, and back to its page
  async function answerCancel(yes: boolean) {
    if (!yes) return setAskCancel(false);
    try {
      await cancelOrder.cancel();
      setAskCancel(false);
      orderPage();
    } catch (err) {
      setAskCancel(false);
      setSaveError(errorOf(err));
    }
  }

  return {
    t,
    loading,
    loadFailed,
    retryLoad,
    catalog,
    rows,
    openKey,
    openRow,
    addRow,
    removeRow,
    foldRow,
    pick,
    setPrice,
    setQuantity,
    askingRows,
    answerTooMany,
    currents,
    figures,
    problems,
    rowTried,
    total,
    unpriced,
    itemsOnly,
    lossRow,
    answerLoss,
    phone,
    setPhone,
    name,
    setName,
    picked,
    setPicked,
    match,
    tried,
    complete,
    steps,
    current: at,
    index,
    reachable,
    summaryOpen,
    setSummaryOpen,
    stepName,
    missingOf,
    leaveDialog,
    show,
    next,
    saving: saving || creating,
    editing: edit !== null,
    justGone,
    namesOf,
    anyBrand,
    askCancel,
    answerCancel,
    cancelling: cancelOrder.cancelling,
    save,
    saveError,
  };
}

export type SaleOrderState = ReturnType<typeof useSaleOrderState>;

const SaleOrderContext = createContext<SaleOrderState | null>(null);
export const SaleOrderProvider = SaleOrderContext.Provider;

export function useSaleOrder() {
  const value = useContext(SaleOrderContext);
  if (!value) throw new Error("useSaleOrder is used outside SaleOrderProvider");
  return value;
}
