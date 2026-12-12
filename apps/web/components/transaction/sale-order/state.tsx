"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { createContext, useContext, useEffect, useState } from "react";

import { useLeaveGuard } from "~/lib/use-leave-guard";
import { isNewName, newName, newNameId } from "~/providers/categories";
import { usePurchaseOrderData } from "~/providers/purchase-order";

import type { ProductGroup } from "../../product/products/product-tile";

import { type Pickable } from "../pickers/ledger-picker";
import { useAnyPartyPhoneMatches } from "../pickers/party-finder";
import { moveCard, useCardHistory } from "../shared/card-steps";
import {
  type AddedItem,
  type Catalog,
  type OrderKind,
  packKey,
  packKeyLabel,
  packParts,
  type RowPick,
  savedIds,
  useCatalog,
  waitingItems,
  withItems,
  withNewProducts,
} from "./catalog";
import { type FixedRow, type SaleOrderEditSeed, seedRows } from "./edit-seed";
import { type ClashAnswer, type ParallelEdit, parallelEdit } from "./parallel";
import { useCancelOrder } from "~/providers/orders";

// the two stages: the rows of what's ordered, then who it's for (and Save)
export type SaleOrderStep = "products" | "party";
const STEPS: SaleOrderStep[] = ["products", "party"];

// what can be added on a purchase order's row
export type AddStep = "category" | "sub" | "pack";

// one row as typed: its picks (the category, sub-category and pack size) and how many. No brand and no price: a sale
// order's are settled when it's sold, a purchase order's when the goods and the bill come
export type OrderRow = RowPick & {
  key: string;
  quantity: string;
  // Edit: a row already on the order (its picks fixed); none for a row added now
  fixed: FixedRow | null;
  // its category and sub-category as named when picked: still said once its products are inactive and gone from the
  // dropdowns
  named?: { category: string; sub: string };
};

const newRow = (): OrderRow => ({
  key: crypto.randomUUID(),
  categoryId: null,
  subCategoryId: null,
  groupKey: null,
  pack: null,
  quantity: "",
  fixed: null,
});

// a phone as a mobile number: 10 digits, 6 to 9 first
const mobileOk = (phone: string) => /^[6-9]\d{9}$/.test(phone);

// everything the order form holds and works out, a sale order's or (`kind` purchase) a purchase order's: the same rows
// and party. A purchase order's takes items not stocked yet too (+ Category / + Sub-category / + Pack size), asks nothing
// about more than is free, its party is a supplier, and it has its own save. Made once in SaleOrderForm; every part
// reads it with useSaleOrder()
export function useSaleOrderState({
  onDiscard,
  edit = null,
  kind = "sale",
  from = null,
  onSending,
}: {
  onDiscard: () => void;
  // Edit: its own save or cancel is on its way (the order may stop being pending by it), or didn't go through
  onSending?: (sending: boolean) => void;
  edit?: SaleOrderEditSeed | null;
  kind?: OrderKind;
  // Edit, opened from a dispatch on the order: the way back there
  from?: { back: () => void; saved: () => void; guard: boolean } | null;
}) {
  const sale = kind === "sale";
  const t = useTranslations("orders");
  const router = useRouter();
  const {
    products,
    loading,
    loadFailed,
    retryLoad,
    waiting,
    saveOrder,
    saveSaleOrder,
    updateOrder,
    updateSaleOrder,
    refreshOrder,
    saving: creating,
    saved,
  } = usePurchaseOrderData();
  // a purchase order's items with no product yet: those added on its rows (kept here, sent by name with the order), and
  // those other pending orders wait for (offered in the dropdowns, so a name isn't added twice; one that stops waiting
  // while the form is open stays, a row may have picked it)
  const [items, setItems] = useState<AddedItem[]>([]);
  const [known, setKnown] = useState<AddedItem[]>(() => waitingItems(waiting ?? []));
  useEffect(() => {
    const key = (w: AddedItem) => `${w.categoryId}|${w.subCategoryId}|${packKey(w)}`;
    setKnown((all) => {
      const have = new Set(all.map(key));
      const fresh = waitingItems(waiting ?? []).filter((w) => !have.has(key(w)));
      return fresh.length > 0 ? [...all, ...fresh] : all;
    });
  }, [waiting]);
  // the stock and prices the rows read: as they were when the form opened (or Next was last tapped), so nothing moves
  // while the rows are typed in. Next compares them with now (`live`) and asks about each row that changed
  const [seen, setSeen] = useState<ProductGroup[] | null>(null);
  const ready = products !== undefined;
  useEffect(() => {
    if (!seen && ready) setSeen(products!);
    // (once, when they first come)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);
  // a product added or made active meanwhile joins the dropdowns by itself, copied once as the rest were: its stock
  // doesn't move after that either, and nothing picked or typed changes
  useEffect(() => {
    if (!seen || !products) return;
    const merged = withNewProducts(seen, products, kind);
    if (merged !== seen) setSeen(merged);
  }, [seen, products, kind]);
  const base = seen ?? products ?? [];
  const allProducts = withItems(base, [...known, ...items]);
  const catalog: Catalog = useCatalog(allProducts, kind);
  const liveCatalog: Catalog = useCatalog(withItems(products ?? [], [...known, ...items]), kind);

  // the rows (one to start with, open; Edit: the order's rows still waiting, all folded), and which one is open
  const [seeded] = useState<OrderRow[] | null>(() =>
    edit ? seedRows(edit, allProducts) : null,
  );
  const [rows, setRows] = useState<OrderRow[]>(() => seeded ?? [newRow()]);
  // (two at most: the row being filled, kept open while it has something missing, and the one opened after it)
  const [openKeys, setOpenKeys] = useState<string[]>(() => (edit ? [] : [rows[0]!.key]));
  const isOpen = (key: string) => openKeys.includes(key);
  // a row opened beside the last one open (any other open row folds)
  const openToo = (key: string) =>
    setOpenKeys((ks) => (ks.includes(key) ? ks : [...ks.slice(-1), key]));
  // Edit: the order's lines as they are now (a sale dispatching from this order, or a purchase arriving on a purchase
  // order, moves them while it's open). The rows keep what they had when opened until Save, which asks about each
  // row that moved meanwhile
  const liveLines = edit?.lines;
  // the order's lines as the rows stand on them: as opened, then as they were at each Save that asked about changes. Sent
  // with the save, which is refused if the order has moved on since
  const [basis, setBasis] = useState(() => edit?.lines ?? []);
  const liveLine = (r: OrderRow) =>
    r.fixed ? liveLines?.find((x) => x.id === r.fixed!.lineId) : undefined;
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
  // a phone any party of ours already has (a customer, a supplier, anyone): shown with Use them / Change phone, the name
  // hidden until then
  const matches = useAnyPartyPhoneMatches(phone);
  const match = !picked && matches.length > 0 ? matches[0]! : null;

  // a row of any brand (no brand picked; one on the order: no product)
  const anyBrand = (r: OrderRow) => (r.fixed ? r.fixed.productId === null : r.groupKey === null);
  // how many are free for each row, from a catalogue (the one seen, or now's). What a row already on the order holds back
  // counts as free for it (`live`: what it holds back as it is now, not as when it was seen)
  const currentsOf = (cat: Catalog, live = false) => {
    const own = rows.map((r) => {
      // (a product on the order that's not listed any more: its own figures, never every brand's)
      const c = r.fixed?.productId && r.groupKey === null ? null : cat.current(r);
      if (!r.fixed) return c && { free: Math.max(0, c.free) };
      const held = live ? (liveLine(r)?.held ?? r.fixed.held) : r.fixed.held;
      return { free: Math.max(0, (c?.free ?? 0) + held) };
    });
    // (an older order may name a brand on one row and only the pack size on another: the second leaves out what the first
    // takes, so the two never count the same bags)
    return own.map((c, i) => {
      const r = rows[i]!;
      if (!c || !anyBrand(r) || !r.subCategoryId || !r.pack) return c;
      const taken = rows.reduce((sum, o, j) => {
        if (j === i || anyBrand(o) || o.subCategoryId !== r.subCategoryId || o.pack !== r.pack)
          return sum;
        const held = o.fixed?.held ?? 0;
        return sum + Math.max(0, Math.min(Number(o.quantity) || 0, own[j]?.free ?? 0) - held);
      }, 0);
      return { free: Math.max(0, c.free - taken) };
    });
  };
  // the rows' figures as seen, and as they are now (asked about at Next)
  const currents = currentsOf(catalog);
  const fresh = currentsOf(liveCatalog, true);
  // a row's names as shown: an order's row as it was ordered, a new one from its picks
  const namesOf = (r: OrderRow) =>
    r.fixed?.names ?? {
      category: catalog.categoryName(r.categoryId) || (r.named?.category ?? ""),
      sub: catalog.subCategoryName(r.categoryId, r.subCategoryId) || (r.named?.sub ?? ""),
      brand: "",
      pack: r.pack ? packKeyLabel(r.pack) : "",
    };

  // what an item stands for, to tell two rows apart: its sub-category (one that's only a name, under its category) and
  // the whole pack size, every brand of it
  const keyOf = (pick: RowPick) =>
    pick.subCategoryId && pick.pack
      ? `${isNewName(pick.subCategoryId) ? `${pick.categoryId}|` : ""}${pick.subCategoryId}|${pick.pack}`
      : null;
  const keyed = rows.map(keyOf);

  // what row i may still pick: nothing another row already has. A pack size another row has is gone from Pack size; a
  // sub-category with none left, and a category with no sub-category left, are gone from their dropdowns (not a purchase
  // order's: another pack size can be added there)
  function choicesFor(i: number) {
    const blocked = new Set(keyed.filter((_, j) => j !== i));
    const packs = (pick: RowPick) =>
      catalog.packs(pick).filter((p) => !blocked.has(keyOf({ ...pick, pack: p.id })));
    const subCategories = (cat: string | null) =>
      catalog
        .subCategories(cat)
        .filter(
          (s) =>
            !sale ||
            packs({ categoryId: cat, subCategoryId: s.id, groupKey: null, pack: null }).length > 0,
        );
    const categories = catalog.categories.filter((c) => subCategories(c.id).length > 0);
    return { categories, subCategories, packs };
  }
  // a row's picks and quantity still missing
  function problemsOf(r: OrderRow) {
    const fixed = r.fixed !== null;
    return {
      category: !fixed && r.categoryId === null,
      subCategory: !fixed && r.subCategoryId === null,
      pack: !fixed && r.pack === null,
      quantity: (Number(r.quantity) || 0) < 1,
    };
  }
  const problems = rows.map(problemsOf);

  // the item added on this order's row, if it's one (shown as New); and whether a name is one added here (not one
  // another order waits for): only those have the pen and the bin
  const own = items.map((x) => savedIds(x, base));
  const others = known.map((x) => savedIds(x, base));
  const ownItem = (r: RowPick) =>
    own.find(
      (x) =>
        x.categoryId === r.categoryId && x.subCategoryId === r.subCategoryId && packKey(x) === r.pack,
    );
  const isNew = (r: OrderRow) => !r.fixed && ownItem(r) !== undefined;
  const isOwn = (r: RowPick, level: AddStep) =>
    level === "category"
      ? r.categoryId !== null &&
        isNewName(r.categoryId) &&
        !others.some((x) => x.categoryId === r.categoryId)
      : level === "sub"
        ? r.subCategoryId !== null &&
          isNewName(r.subCategoryId) &&
          !others.some(
            (x) => x.categoryId === r.categoryId && x.subCategoryId === r.subCategoryId,
          )
        : ownItem(r) !== undefined;
  // one no row uses any more (its row removed or picked again) goes: nothing added on the order lingers
  useEffect(() => {
    if (own.some((x) => !rows.some((r) => ownItem(r) === x)))
      setItems(own.filter((x) => rows.some((r) => ownItem(r) === x)));
    // (on a row's change only)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);
  // a category or sub-category that was only a name when picked, and is saved now (another order's goods came): the row
  // takes the saved one
  useEffect(() => {
    setRows((all) => {
      const next = all.map((r) => savedIds(r, base));
      return next.some((r, i) => r !== all[i]) ? next : all;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seen]);

  // a row's + Category / + Sub-category / + Pack size (a purchase order's): a popup for that level. A name's Add picks it
  // on the row at once (the levels under it are added from their own dropdowns); the pack size's Add keeps the item on
  // the order. Nothing is saved but the names, with the order
  // (`edit`: the row's pen, the one added there changed)
  const [adding, setAdding] = useState<{ key: string; step: AddStep; edit: boolean } | null>(null);
  const startAdd = (key: string, step: AddStep) => setAdding({ key, step, edit: false });
  const startEdit = (key: string, step: AddStep) => setAdding({ key, step, edit: true });
  const rowAdding = adding ? (rows.find((r) => r.key === adding.key) ?? null) : null;
  // the pen's Save: the name added changed wherever it's used (the rows and the items kept on the order), the row's other
  // picks and its quantity kept
  function renameAdded(typed: string) {
    const r = rowAdding!;
    const level = adding!.step;
    setAdding(null);
    const now = newNameId(typed);
    const change = <T extends RowPick | AddedItem>(x: T): T => {
      if (x.categoryId !== r.categoryId) return x;
      if (level === "category") return { ...x, categoryId: now, ...("categoryName" in x ? { categoryName: typed } : {}) };
      if (x.subCategoryId !== r.subCategoryId) return x;
      return { ...x, subCategoryId: now, ...("subCategoryName" in x ? { subCategoryName: typed } : {}) };
    };
    setRows((all) => all.map(change));
    setItems(own.map(change));
  }
  // a name's Add (or Use it): picked on the row, as a pick from the dropdown is (what's under it cleared)
  function addPicked(patch: Partial<RowPick>) {
    const a = adding!;
    setAdding(null);
    pick(a.key, patch);
  }
  // the pack size's Add: the item kept on the order and picked on the row; the pen's Save: the same item with the new
  // pack size (its quantity kept)
  function keepPack(size: Pick<AddedItem, "packSizeCode" | "packSize" | "packCount">) {
    const r = rowAdding!;
    const was = adding!.edit ? ownItem(r) : undefined;
    setAdding(null);
    const item: AddedItem = {
      categoryId: r.categoryId!,
      categoryName: catalog.categoryName(r.categoryId).toLowerCase(),
      subCategoryId: r.subCategoryId!,
      subCategoryName: catalog.subCategoryName(r.categoryId, r.subCategoryId).toLowerCase(),
      ...size,
    };
    setItems([...own.filter((x) => x !== was), item]);
    setRows((all) => all.map((x) => (x.key === r.key ? { ...x, pack: packKey(size) } : x)));
  }
  const closeAdd = () => setAdding(null);
  // the bin beside the pen on one added on the row: taken off it with everything under it (and the quantity), so its +
  // comes back
  function removeAdded(key: string, level: AddStep) {
    const clear =
      level === "category"
        ? { categoryId: null, subCategoryId: null, pack: null }
        : level === "sub"
          ? { subCategoryId: null, pack: null }
          : { pack: null };
    setRows((all) => all.map((r) => (r.key === key ? { ...r, ...clear, quantity: "" } : r)));
  }
  const rowOk = (key: string) =>
    !rows.some((r, i) => r.key === key && Object.values(problems[i]!).some(Boolean));
  // the first row with something missing
  const firstBad = () => rows.find((r) => !rowOk(r.key))?.key;

  // a row's category, sub-category or pack size picked: what's under it is cleared with the quantity, and a lone
  // sub-category or pack size is picked by itself (a row already on the order isn't picked again; the same choice picked
  // again changes nothing)
  function pick(key: string, patch: Partial<RowPick>) {
    const i = rows.findIndex((r) => r.key === key);
    const r = rows[i];
    if (!r || r.fixed) return;
    if ((Object.keys(patch) as (keyof RowPick)[]).every((k) => r[k] === patch[k])) return;
    const left = choicesFor(i);
    const next: OrderRow = { ...r, ...patch, groupKey: null, quantity: "" };
    if ("categoryId" in patch) next.subCategoryId = null;
    if (!("pack" in patch)) next.pack = null;
    const subs = left.subCategories(next.categoryId);
    if (next.categoryId && !next.subCategoryId && subs.length === 1)
      next.subCategoryId = subs[0]!.id;
    const packs = next.subCategoryId ? left.packs(next) : [];
    if (!next.pack && packs.length === 1) next.pack = packs[0]!.id;
    // (a category kept, its own products gone: still its name)
    const category = catalog.categoryName(next.categoryId);
    next.named = {
      category: category || (next.categoryId === r.categoryId ? (r.named?.category ?? "") : ""),
      sub: catalog.subCategoryName(next.categoryId, next.subCategoryId),
    };
    setRows((all) => all.map((x) => (x.key === r.key ? next : x)));
  }
  const setQuantity = (key: string, v: string) =>
    setRows((all) => all.map((r) => (r.key === key ? { ...r, quantity: v } : r)));

  // a row ordered at more than what's free: asked about (Go back / Yes, order) before it folds or the stage moves
  // on; a yes holds for that quantity and that free count only (another row's change that lowers it asks again)
  const [bigOk, setBigOk] = useState<Record<string, string>>({});
  // (a purchase order brings stock in: never asked)
  const tooMany = (r: OrderRow, i: number) => {
    const c = currents[i];
    return (
      sale &&
      c != null &&
      (Number(r.quantity) || 0) > c.free &&
      bigOk[r.key] !== `${r.quantity}|${c.free}`
    );
  };
  const [asking, setAsking] = useState<{ keys: string[]; then: () => void } | null>(null);
  // the rows asked about: each with its names, the quantity and how many are free
  const askingRows = (asking?.keys ?? []).map((key) => {
    const i = rows.findIndex((r) => r.key === key);
    const r = rows[i]!;
    return {
      key,
      ...namesOf(r),
      quantity: Number(r.quantity) || 0,
      free: currents[i]?.free ?? 0,
    };
  });
  // go on, or first ask about each row ordered at more than what's free (one popup per row, one after another: Yes, order
  // goes on to the next; Go back stops there)
  function unlessTooMany(then: () => void, accepted: string[] = []) {
    const big = rows.find((r, i) => !accepted.includes(r.key) && tooMany(r, i));
    if (!big) return then();
    setAsking({ keys: [big.key], then: () => unlessTooMany(then, [...accepted, big.key]) });
  }
  function answerTooMany(yes: boolean) {
    if (!asking) return;
    // (closed first: going on may ask about the next row)
    setAsking(null);
    if (yes) {
      setBigOk((all) => ({
        ...all,
        ...Object.fromEntries(
          asking.keys.map((k) => {
            const i = rows.findIndex((r) => r.key === k);
            return [k, `${rows[i]!.quantity}|${currents[i]?.free ?? 0}`];
          }),
        ),
      }));
      asking.then();
    } else {
      // Go back: the row asked about opens alone, every other row folds, and the page scrolls to it (its top
      // under the header) to change its quantity
      const key = asking.keys[0]!;
      setOpenKeys([key]);
      setTimeout(
        () =>
          document
            .querySelector(`[data-row="${key}"]`)
            ?.scrollIntoView({ behavior: "smooth", block: "start" }),
        50,
      );
    }
  }

  // + Product: every row must be whole first (else the first with something missing opens, red); then the open ones
  // fold and a new one opens
  // (the rows that show what's missing: tapped to fold, or + Product with something missing)
  const [rowTried, setRowTried] = useState<string[]>([]);
  const markTried = (key: string) => setRowTried((ks) => (ks.includes(key) ? ks : [...ks, key]));
  function addRow() {
    const bad = firstBad();
    if (bad) {
      openToo(bad);
      return markTried(bad);
    }
    unlessTooMany(openNewRow);
  }
  function openNewRow() {
    const row = newRow();
    setRows((all) => [...all, row]);
    setOpenKeys([row.key]);
    setRowTried([]);
  }
  // the up arrow: the row folds once it's whole (else it shows what's missing); other open rows stay open. More than is
  // free is asked only at + Product and Next
  function foldRow(key: string) {
    if (!rowOk(key)) return markTried(key);
    setOpenKeys((ks) => ks.filter((k) => k !== key));
    setRowTried((ks) => ks.filter((k) => k !== key));
  }
  // a folded row opened: the row being filled stays open beside it while it has something missing (the latest such
  // one); every other open row folds
  const unfinished = (key: string) => !rowOk(key);
  const openRow = (key: string) => setOpenKeys((ks) => [...ks.filter(unfinished).slice(-1), key]);
  // the bin: the row goes (the last one gives way to an empty one, open; in Edit none may be left: Save then asks
  // whether to cancel the order)
  function removeRow(key: string) {
    const left = rows.filter((r) => r.key !== key);
    const next = left.length > 0 || edit ? left : [newRow()];
    setRows(next);
    setOpenKeys((ks) => (left.length > 0 || edit ? ks.filter((k) => k !== key) : [next[0]!.key]));
    setRowTried((ks) => ks.filter((k) => k !== key));
  }

  // when each stage is filled in
  const complete: Record<SaleOrderStep, boolean> = {
    products: rows.length > 0 && firstBad() === undefined,
    party: picked !== null || (mobileOk(phone) && name.trim() !== "" && !match),
  };
  const [at, setAt] = useState<SaleOrderStep>("products");
  // Edit has the Products stage only (the customer stays)
  const steps: SaleOrderStep[] = edit ? ["products"] : STEPS;
  const index = steps.indexOf(at);
  const reachable = (s: SaleOrderStep) =>
    s === "products" ||
    (complete.products && !rows.some(tooMany));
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
      const bad = firstBad();
      if (bad) {
        openToo(bad);
        markTried(bad);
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
    // the products stage: first each row whose product or stock changed meanwhile, then the rows' own question (more
    // than is free) with the figures as they are now
    if (at === "products") afterChanges("next");
    else then();
  }
  // first every row's Available turns to now's; then each row whose product or stock changed is asked about, one at a
  // time; then the rows' own questions run before going on (Next: the next stage; Edit's Save: the edit is sent)
  function afterChanges(go: "next" | "save") {
    const list = changesNow();
    if (products) setSeen(products);
    // (Edit: each row already on the order takes its line as it is now: what went out meanwhile, what it holds back)
    if (liveLines)
      setRows((all) =>
        all.map((r) => {
          const l = liveLine(r);
          if (!r.fixed || !l) return r;
          return {
            ...r,
            fixed: { ...r.fixed, held: l.held ?? 0 },
          };
        }),
      );
    setBasis((all) =>
      all.map((b) => ({ ...b, moved: liveLines?.find((l) => l.id === b.id)?.moved ?? b.moved })),
    );
    askChanges(list, () => setRecheck((n) => ({ n: n.n + 1, go })));
  }
  // (merged: Edit's Save, once what another edit changed is on the rows)
  const [recheck, setRecheck] = useState<{ n: number; go: "merged" | "next" | "save" }>({
    n: 0,
    go: "next",
  });
  useEffect(() => {
    if (!recheck.n) return;
    if (recheck.go === "merged") return afterChanges("save");
    // (the last item just taken off, its product inactive: nothing to go on with)
    if (rows.length === 0) return setAskCancel(true);
    if (!complete.products) return guide();
    unlessTooMany(
      recheck.go === "next" ? () => show(steps[index + 1]!) : () => void sendEdit(),
    );
    // (on Next or Save only)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recheck]);

  // what changed for the rows since they were seen: Edit, what of a row went out (came in) meanwhile, of what was left
  // to; free stock that went (a sale order's; only when a row now wants more than is free; not for a row that went out,
  // asked about already)
  // (`names`: the row as it read when asked, for a product that's gone from the dropdowns since)
  type Change = {
    key: string;
    kind: "inactive" | "dispatch" | "stock";
    was: number;
    now: number;
    yours: number;
    names?: ReturnType<typeof namesOf>;
  };
  // a sale order's row with no active product left in its sub-category and pack size, however it went (a row of an older
  // order that names its product: that one): it can't be sold, so it's asked about first and nothing else of it is. Never
  // a purchase order's: which brand comes, and whether an inactive one is made active, is settled when the goods come
  const madeInactive = (r: OrderRow) => {
    if (!sale || !products || !r.pack) return false;
    const id = r.fixed?.productId;
    return id
      ? !products.some((g) => g.packs.some((p) => p.productId === id && p.isActive))
      : liveCatalog.productIds(r).length === 0;
  };
  const inactiveNow = () =>
    rows
      .filter(madeInactive)
      .map((r): Change => ({
        key: r.key,
        kind: "inactive",
        was: 0,
        now: 0,
        yours: 0,
        names: namesOf(r),
      }));
  function changesNow(): Change[] {
    const off = inactiveNow();
    const isOff = (key: string) => off.some((c) => c.key === key);
    const now = rows.flatMap((r) => {
      const out: Change[] = [];
      if (isOff(r.key)) return out;
      const qty = Number(r.quantity) || 0;
      const l = liveLine(r);
      const b = basis.find((x) => x.id === r.fixed?.lineId);
      if (l && b) {
        const gone = Math.max(0, l.moved - b.moved);
        const was = b.quantity - b.moved;
        if (gone > 0)
          out.push({ key: r.key, kind: "dispatch", was, now: Math.max(0, was - gone), yours: qty });
      }
      return out;
    });
    const more = rows.flatMap((r, i) => {
      const a = currents[i];
      const b = fresh[i];
      if (!a || !b) return [];
      const out: Change[] = [];
      const qty = Number(r.quantity) || 0;
      const went = now.some((c) => c.key === r.key) || isOff(r.key);
      if (isOff(r.key)) return out;
      if (sale && !went && b.free < a.free && qty > b.free)
        out.push({ key: r.key, kind: "stock", was: a.free, now: b.free, yours: qty });
      return out;
    });
    // (row by row: each row's changes together, in the rows' order)
    const order = (c: Change) => rows.findIndex((r) => r.key === c.key);
    const found = [...off, ...now, ...more].sort((x, y) => order(x) - order(y));
    // (and those not asked yet when a Yes stopped the last round: still asked, while they still hold — the row there,
    // its quantity still over what's free)
    const left = leftover.filter((c) => {
      const r = rows.find((x) => x.key === c.key);
      if (!r || found.some((x) => x.key === c.key && x.kind === c.kind)) return false;
      // (an inactive one is worked out again each time)
      if (c.kind === "inactive") return false;
      if (c.kind === "dispatch") return true;
      return (Number(r.quantity) || 0) > c.now;
    });
    setLeftover([]);
    return [...found, ...left];
  }
  const [leftover, setLeftover] = useState<Change[]>([]);
  // one popup per change, one after another: Continue keeps what was typed and goes on; Change stops there, the row open
  // alone (scrolled to) with the figures as they are now
  const [askingChange, setAskingChange] = useState<
    (Change & { rest: Change[]; then: () => void }) | null
  >(null);
  function askChanges(list: Change[], done: () => void) {
    if (list.length === 0) return done();
    setAskingChange({
      ...list[0]!,
      rest: list.slice(1),
      then: () => askChanges(list.slice(1), done),
    });
  }
  // (an inactive product's Remove: the row goes, and the next question comes)
  function removeInactive() {
    const a = askingChange;
    setAskingChange(null);
    if (!a) return;
    removeRow(a.key);
    a.then();
  }
  function answerChange(cont: boolean) {
    const a = askingChange;
    setAskingChange(null);
    if (!a) return;
    if (cont) {
      // (more than is free, kept: not asked again for this quantity and free)
      if (a.kind === "stock") setBigOk((all) => ({ ...all, [a.key]: `${a.yours}|${a.now}` }));
      return a.then();
    }
    // (the changes not asked yet wait for the next Next; every row's figures are already now's)
    setLeftover(a.rest);
    setOpenKeys([a.key]);
    setTimeout(
      () =>
        document
          .querySelector(`[data-row="${a.key}"]`)
          ?.scrollIntoView({ behavior: "smooth", block: "start" }),
      50,
    );
  }
  // the row asked about, as the popup names it
  const changeRow = askingChange
    ? {
        ...askingChange,
        names: askingChange.names ?? namesOf(rows.find((r) => r.key === askingChange.key)!),
      }
    : null;

  const stepName = (s: SaleOrderStep) => t(`steps.${s}`);
  // what the stage still needs, once Next or Save was tapped
  const missingOf = (s: SaleOrderStep) =>
    s === "products"
      ? t("rows.fill")
      : t(sale ? "missing.party" : "missing.partySupplier");

  // leaving with something entered asks first (not after a save, which goes on to its own page)
  // (Edit: anything changed from the order)
  const shape = (list: OrderRow[]) =>
    JSON.stringify(list.map((r) => [r.key, r.pack, r.quantity]));
  const dirty = seeded
    ? shape(rows) !== shape(seeded)
    : rows.some((r) => r.categoryId !== null) || phone !== "" || name !== "";
  const { dialog: leaveDialog } = useLeaveGuard(!saved && dirty && (from?.guard ?? true), onDiscard);
  // Back to the dispatch: with something changed, asked first
  const [askBack, setAskBack] = useState(false);
  const back = from && (() => (dirty ? setAskBack(true) : from.back()));
  function answerBack(discard: boolean) {
    setAskBack(false);
    if (discard) from?.back();
  }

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

  // a purchase order's row as it's sent: a saved sub-category and the pack size, or an item not stocked yet by its names
  const itemOf = (r: OrderRow) => {
    const size = packParts(r.pack!);
    return isNewName(r.subCategoryId!)
      ? {
          open: null,
          newItem: {
            categoryId: isNewName(r.categoryId!) ? null : r.categoryId,
            categoryName: catalog.categoryName(r.categoryId).toLowerCase(),
            subCategoryName: newName(r.subCategoryId!),
            ...size,
          },
        }
      : { open: { subCategoryId: r.subCategoryId!, ...size }, newItem: null };
  };

  // Save tapped and still working: the button says so and can't be tapped again
  const [saving, setSaving] = useState(false);
  async function save() {
    if (edit) return saveEdit();
    if (!complete.products) {
      show("products");
      return guide();
    }
    if (!complete.party) return guide();
    // (a sale order: a product deleted or made inactive since Next is asked about, back on its stage)
    const off = sale ? inactiveNow() : [];
    if (off.length > 0) {
      show("products");
      return askChanges(off, () => {});
    }
    setSaving(true);
    setSaveError(null);
    try {
      // a purchase order: the supplier picked, or a name and phone kept on the order
      if (!sale) {
        const order = await saveOrder({
          saveKey,
          partyId: picked?.referenceId ?? null,
          supplier: picked ? null : { name: name.trim(), phone },
          expectedDeliveryDate: null,
          lines: rows.map((r) => ({ ...itemOf(r), quantity: Number(r.quantity) })),
          remarks: null,
        });
        router.replace(`/transaction/order/${order.id}`);
        return;
      }
      const order = await saveSaleOrder({
        saveKey,
        partyId: picked?.referenceId ?? null,
        customer: picked ? null : { name: name.trim(), phone, address: null },
        expectedDeliveryDate: null,
        // (no brand and no price: settled when it's sold)
        lines: rows.map((r) => ({
          productId: null,
          open: { subCategoryId: r.subCategoryId!, ...packParts(r.pack!) },
          quantity: Number(r.quantity),
          rateBeforeGst: null,
          discount: 0,
        })),
        remarks: null,
      });
      // on to its own page; replace, so going back doesn't land on the filled form
      router.replace(`/transaction/order/sale/${order.id}`);
    } catch (err) {
      setSaving(false);
      setSaveError(errorOf(err));
    }
  }

  // Edit's Save: no rows left asks whether to cancel the order; else the rows must be whole, then what changed and a
  // quantity over what's free are asked about, then it's saved over the order and back to its page
  const [askCancel, setAskCancel] = useState(false);
  const cancelOrder = useCancelOrder(kind, edit?.id ?? "");
  const orderPage = () => router.replace(`/order/${kind}/${edit!.id}`);
  function saveEdit() {
    if (rows.length > 0 && !complete.products) return guide();
    setSaveError(null);
    const found = parallelEdit({ basis, live: edit!.lines, rows, namesOf, products: allProducts });
    if (!found) return rows.length === 0 ? setAskCancel(true) : afterChanges("save");
    const who = [
      ...new Set((edit!.edits ?? []).filter((e) => !knownEdits.includes(e.editId)).map((e) => e.byName)),
    ];
    const asking: AskingEdit = {
      found,
      who: who.length > 0 ? who.join(", ") : t("parallel.someone"),
      edits: (edit!.edits ?? []).map((e) => e.editId),
      answers: {},
      accept: true,
      at: found.changes.length > 0 ? -1 : 0,
    };
    goOnEdit(asking);
  }

  // another edit of the order was saved meanwhile: what they changed (one popup), then each item both changed, one at a
  // time; nothing on the form moves until the last answer
  type AskingEdit = {
    found: ParallelEdit;
    who: string;
    edits: string[];
    answers: Record<string, ClashAnswer>;
    // what they changed: taken, or not
    accept: boolean;
    // the clash being asked; -1: what they changed
    at: number;
  };
  const [knownEdits, setKnownEdits] = useState(() => (edit?.edits ?? []).map((e) => e.editId));
  const [askingEditState, setAskingEdit] = useState<AskingEdit | null>(null);
  function goOnEdit(a: AskingEdit) {
    if (a.at < a.found.clashes.length) return setAskingEdit(a);
    setAskingEdit(null);
    const next = a.found.settle(a.answers, a.accept);
    setRows(next.rows);
    setBasis(next.basis);
    setKnownEdits(a.edits);
    // (then the other checks, on the rows as they are now)
    setRecheck((n) => ({ n: n.n + 1, go: "merged" }));
  }
  const answerChanges = (accept: boolean) =>
    askingEditState && goOnEdit({ ...askingEditState, accept, at: 0 });
  function answerClash(answer: ClashAnswer) {
    const a = askingEditState;
    if (!a) return;
    const key = a.found.clashes[a.at]!.key;
    goOnEdit({ ...a, answers: { ...a.answers, [key]: answer }, at: a.at + 1 });
  }
  const askingEdit = askingEditState && {
    who: askingEditState.who,
    changes: askingEditState.found.changes,
    clash: askingEditState.at < 0 ? null : askingEditState.found.clashes[askingEditState.at]!,
  };

  // a save refused (both saved at once): once the order as it is now has come, Save goes again and asks
  const [refused, setRefused] = useState<SaleOrderEditSeed["lines"] | null>(null);
  useEffect(() => {
    if (!refused || !edit || edit.lines === refused) return;
    const key = (lines: SaleOrderEditSeed["lines"]) => JSON.stringify(lines.map((l) => [l.id, l.quantity, l.moved]));
    if (key(edit.lines) === key(refused)) return;
    setRefused(null);
    setSaving(false);
    saveEdit();
    // (on the order's change only)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refused, edit]);
  // (nothing new came after all: Save can be tapped again)
  useEffect(() => {
    if (!refused) return;
    const wait = setTimeout(() => {
      setRefused(null);
      setSaving(false);
      setSaveError(t("errors.failed"));
    }, 3000);
    return () => clearTimeout(wait);
  }, [refused, t]);
  async function sendEdit() {
    setSaving(true);
    setSaveError(null);
    onSending?.(true);
    const seen = basis.map((b) => ({ lineId: b.id, quantity: b.quantity, moved: b.moved }));
    // each row with the order's line it's on: its own, or (the order had it and all of it went: more of it goes on that
    // same line) the one it had; a new row has none
    const on = rows.map((r) => {
      if (r.fixed) return edit!.lines.find((l) => l.id === r.fixed!.lineId);
      const done = edit!.lines.find(
        (l) =>
          l.quantity <= l.moved &&
          !l.productId &&
          l.subCategoryId === r.subCategoryId &&
          packKey(l) === r.pack,
      );
      return done && !rows.some((x) => x.fixed?.lineId === done.id) ? done : undefined;
    });
    try {
      if (sale)
        await updateSaleOrder({
          id: edit!.id,
          seen,
          lines: rows.map((r, i) => {
            const quantity = Number(r.quantity);
            // (an older order's price stays as it was agreed)
            return on[i]
              ? { lineId: on[i].id, quantity, rateBeforeGst: on[i].rateBeforeGst }
              : {
                  productId: null,
                  open: { subCategoryId: r.subCategoryId!, ...packParts(r.pack!) },
                  quantity,
                  rateBeforeGst: null,
                };
          }),
        });
      else
        await updateOrder({
          id: edit!.id,
          seen,
          lines: rows.map((r, i) => ({
            ...(on[i] ? { lineId: on[i].id } : itemOf(r)),
            quantity: Number(r.quantity),
          })),
        });
      if (from) from.saved();
      else orderPage();
    } catch (err) {
      onSending?.(false);
      const code = (err as { data?: { code?: string } })?.data?.code;
      // (the order isn't as it was shown, or can't be changed any more: read again, then asked or said)
      if (code === "CONFLICT" || code === "PRECONDITION_FAILED") {
        try {
          await refreshOrder(kind, edit!.id);
          if (code === "CONFLICT") return setRefused(basis);
        } catch {
          // (couldn't read it: said under Save)
        }
      }
      setSaving(false);
      setSaveError(errorOf(err));
    }
  }
  // Yes to cancelling: the order is cancelled, and back to its page
  async function answerCancel(yes: boolean) {
    if (!yes) return setAskCancel(false);
    onSending?.(true);
    try {
      await cancelOrder.cancel();
      setAskCancel(false);
      orderPage();
    } catch (err) {
      onSending?.(false);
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
    choicesFor,
    rows,
    isOpen,
    openRow,
    addRow,
    removeRow,
    foldRow,
    isNew,
    isOwn,
    allProducts,
    adding,
    rowAdding,
    startAdd,
    addPicked,
    startEdit,
    removeAdded,
    renameAdded,
    closeAdd,
    keepPack,
    pick,
    changeRow,
    answerChange,
    removeInactive,
    setQuantity,
    askingRows,
    answerTooMany,
    currents,
    problems,
    rowTried,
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
    back,
    askBack,
    answerBack,
    sale,
    namesOf,
    askingEdit,
    answerChanges,
    answerClash,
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
