"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { createContext, useContext, useState } from "react";

import { parseAmount } from "~/lib/price";
import { useLeaveGuard } from "~/lib/use-leave-guard";
import { usePurchaseOrderData } from "~/providers/purchase-order";

import { type Pickable } from "../pickers/ledger-picker";
import { usePhoneMatches } from "../pickers/party-finder";
import { lineFigures } from "../order/new/state";
import { moveCard, useCardHistory } from "../shared/card-steps";
import { type Catalog, packKeyLabel, packParts, type RowPick, useCatalog } from "./catalog";

// the two stages: the rows of what's ordered, then who it's for (and Save)
export type SaleOrderStep = "products" | "party";
const STEPS: SaleOrderStep[] = ["products", "party"];

// one row as typed: its picks, the price with GST (`priceTyped` once the user typed it: never filled again) and how many
export type OrderRow = RowPick & {
  key: string;
  priceGst: string;
  priceTyped: boolean;
  quantity: string;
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
});

// a phone as a mobile number: 10 digits, 6 to 9 first
const mobileOk = (phone: string) => /^[6-9]\d{9}$/.test(phone);

// everything the sale order form holds and works out. Made once in SaleOrderForm; every part reads it with
// useSaleOrder()
export function useSaleOrderState({ onDiscard }: { onDiscard: () => void }) {
  const t = useTranslations("orders");
  const router = useRouter();
  const {
    products,
    loading,
    loadFailed,
    retryLoad,
    saveSaleOrder,
    saving: creating,
    saved,
  } = usePurchaseOrderData();
  const catalog: Catalog = useCatalog(products ?? []);

  // the rows (one to start with, open), and which one is open
  const [rows, setRows] = useState<OrderRow[]>(() => [newRow()]);
  const [openKey, setOpenKey] = useState<string | null>(() => rows[0]!.key);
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

  // each row's Current (price, how many are free, GST %) and its figures, in paise
  const currents = rows.map((r) => catalog.current(r));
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
  const unpriced = (r: OrderRow) => r.groupKey === null || (parseAmount(r.priceGst) ?? 0) <= 0;
  const itemsOnly = rows.some(unpriced);

  // what's wrong with a row, field by field (shown once Next was tapped): each pick, the price, the quantity; brands
  // that differ in GST (any brand can't be ordered then); the same pack size twice
  const rowKey = (r: OrderRow) => `${r.subCategoryId}|${r.groupKey ?? "any"}|${r.pack}`;
  function problemsOf(r: OrderRow, i: number) {
    const c = currents[i];
    const qty = Number(r.quantity) || 0;
    return {
      category: r.categoryId === null,
      subCategory: r.subCategoryId === null,
      pack: r.pack === null,
      quantity: qty < 1,
      gst: c != null && c.gst === null,
      twice: r.pack !== null && rows.findIndex((o) => rowKey(o) === rowKey(r)) !== i,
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
  // a folded row opened (the open one folds)
  const openRow = (key: string) => {
    setOpenKey(key);
    setRowTried(null);
  };
  // the bin: the row goes (the last one gives way to an empty one)
  function removeRow(key: string) {
    const left = rows.filter((r) => r.key !== key);
    const next = left.length > 0 ? left : [newRow()];
    setRows(next);
    if (openKey === key) setOpenKey(left.length > 0 ? null : next[0]!.key);
  }

  // when each stage is filled in
  const complete: Record<SaleOrderStep, boolean> = {
    products: rows.length > 0 && rows.every((_, i) => rowOk(i)),
    party: picked !== null || (mobileOk(phone) && name.trim() !== "" && !match),
  };
  const [at, setAt] = useState<SaleOrderStep>("products");
  const index = STEPS.indexOf(at);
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
      STEPS.indexOf(step) < index,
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
    const then = () => show(STEPS[index + 1]!);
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
  const dirty = rows.some((r) => r.categoryId !== null) || phone !== "" || name !== "";
  const { dialog: leaveDialog } = useLeaveGuard(!saved && dirty, onDiscard);

  // Save tapped and still working: the button says so and can't be tapped again
  const [saving, setSaving] = useState(false);
  async function save() {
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
      const code = (err as { data?: { code?: string } })?.data?.code;
      setSaveError(
        t(
          code === undefined
            ? "errors.network"
            : code === "TOO_MANY_REQUESTS"
              ? "errors.busy"
              : code === "BAD_REQUEST"
                ? "errors.check"
                : code === "NOT_FOUND" || code === "PRECONDITION_FAILED"
                  ? "errors.gone"
                  : "errors.failed",
        ),
      );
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
    steps: STEPS,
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
