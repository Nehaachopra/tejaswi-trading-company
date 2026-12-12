"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { createContext, useContext, useEffect, useRef, useState } from "react";

import { parseAmount } from "~/lib/price";
import { useLeaveGuard } from "~/lib/use-leave-guard";
import { categoryInput, isNewName, newNameId } from "~/providers/categories";
import { usePurchaseOrderData } from "~/providers/purchase-order";

import type { ProductGroup } from "../../product/products/product-tile";

import { type Pickable } from "../pickers/ledger-picker";
import { useAnyPartyPhoneMatches } from "../pickers/party-finder";
import { lineFigures } from "../order/new/state";
import { moveCard, useCardHistory } from "../shared/card-steps";
import {
  type Catalog,
  DRAFT,
  type DraftProduct,
  isDraft,
  isNewBrand,
  NEW_BRAND,
  type OrderKind,
  packKey,
  packKeyLabel,
  packParts,
  type RowPick,
  useCatalog,
} from "./catalog";
import { type FixedRow, type SaleOrderEditSeed, seedRows } from "./edit-seed";
import { useCancelOrder } from "~/providers/orders";

// the two stages: the rows of what's ordered, then who it's for (and Save)
export type SaleOrderStep = "products" | "party";
const STEPS: SaleOrderStep[] = ["products", "party"];

// one row as typed: its picks, the price with GST and how many
export type OrderRow = RowPick & {
  key: string;
  priceGst: string;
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
  quantity: "",
  fixed: null,
});

// the products with those added on the order's rows (a purchase order's): a new pack size of a brand already there joins
// its brand; a new brand is a product of its own (keyed by its sub-category, brand and name, so it stays the same)
function withDrafts(
  products: ProductGroup[],
  drafts: { id: string; d: DraftProduct }[],
): ProductGroup[] {
  if (drafts.length === 0) return products;
  const out = products.map((g) => ({ ...g, packs: [...g.packs] }));
  for (const { id, d } of drafts) {
    const pack = {
      productId: `${DRAFT}${id}`,
      packSizeCode: d.packSizeCode,
      packSize: d.packSize,
      packCount: d.packCount,
      hsn8Digit: null,
      quantity: 0,
      reservedQuantity: 0,
      unreservedQuantity: 0,
      quantitySold: 0,
      priceAfterGst: null,
      priceBeforeGst: null,
      gstPercent: d.gstPercent,
      weightedAverageCost: null,
      imageUrl: null,
      isActive: true,
    };
    const brand = out.find(
      (g) =>
        g.subCategoryId === d.subCategoryId && g.brand === d.brand && (g.name ?? null) === d.name,
    );
    if (brand) brand.packs.push(pack);
    else
      out.push({
        key: `${DRAFT}${d.subCategoryId}|${d.brand}|${d.name ?? ""}`,
        categoryId: d.categoryId,
        categoryName: d.categoryName,
        subCategoryId: d.subCategoryId,
        subCategoryName: d.subCategoryName,
        brand: d.brand,
        name: d.name,
        hsn4Digit: null,
        imageUrl: null,
        packs: [pack],
      });
  }
  return out;
}

// a phone as a mobile number: 10 digits, 6 to 9 first
const mobileOk = (phone: string) => /^[6-9]\d{9}$/.test(phone);

// everything the order form holds and works out, a sale order's or (`kind` purchase) a purchase order's: the same
// rows and party, with a purchase order's price basis what a pack last came in at, its party a supplier, no question
// about a price below cost or far more than is free, and its own save. Made once in SaleOrderForm; every part reads it
// with useSaleOrder()
export function useSaleOrderState({
  onDiscard,
  edit = null,
  kind = "sale",
  from = null,
}: {
  onDiscard: () => void;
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
    lastPrices,
    saveOrder,
    saveSaleOrder,
    updateOrder,
    updateSaleOrder,
    saving: creating,
    saved,
  } = usePurchaseOrderData();
  // products added on the rows (a purchase order's): kept here, made only when the order is saved
  const [drafts, setDrafts] = useState<{ id: string; d: DraftProduct }[]>([]);
  // the stock and prices the rows read: as they were when the form opened (or Next was last tapped), so nothing moves
  // while the rows are typed in. Next compares them with now (`live`) and asks about each row that changed
  type Seen = {
    products: ProductGroup[];
    lastPrices: { productId: string; priceAfterGst: number }[];
  };
  const [seen, setSeen] = useState<Seen | null>(null);
  const ready = products !== undefined && (sale || lastPrices !== undefined);
  useEffect(() => {
    if (!seen && ready) setSeen({ products: products!, lastPrices: lastPrices ?? [] });
    // (once, when they first come)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);
  const allProducts = withDrafts(seen?.products ?? products ?? [], drafts);
  const catalog: Catalog = useCatalog(allProducts, kind, seen?.lastPrices ?? lastPrices ?? []);
  const liveCatalog: Catalog = useCatalog(
    withDrafts(products ?? [], drafts),
    kind,
    lastPrices ?? [],
  );

  // the rows (one to start with, open; Edit: the order's rows still waiting, all folded), and which one is open
  const [seeded] = useState<OrderRow[] | null>(() =>
    edit ? seedRows(edit, products ?? []) : null,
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
  // each row's Current (price, how many are free, GST %) from a catalogue (the one seen, or now's). A row already on
  // the order keeps its GST % as when ordered, and what it holds back counts as free for it
  // (`live`: what a row already on the order holds back as it is now, not as when it was seen)
  const currentsOf = (cat: Catalog, live = false) => {
    const own = rows.map((r) => {
      const c = cat.current(r);
      if (!r.fixed) return c;
      const held = live ? (liveLine(r)?.held ?? r.fixed.held) : r.fixed.held;
      const price = c?.low ?? parseAmount(r.priceGst) ?? 0;
      return {
        low: c?.low ?? price,
        high: c?.high ?? price,
        free: (c?.free ?? 0) + held,
        gst: r.fixed.gstRate,
        productId: r.fixed.productId,
        cost: c?.cost ?? null,
      };
    });
    // an Any brand row's free leaves out what this order's brand rows of the same sub-category and pack size take (each
    // up to its own brand's free, less what it already holds back), so the two rows never count the same bags; worked
    // out afresh on every change, so editing either row moves the other's figure at once. A brand row keeps its own
    return own.map((c, i) => {
      const r = rows[i]!;
      if (!c || !anyBrand(r) || !r.subCategoryId || !r.pack) return c;
      const taken = rows.reduce((sum, o, j) => {
        if (j === i || anyBrand(o) || o.subCategoryId !== r.subCategoryId || o.pack !== r.pack)
          return sum;
        const held = o.fixed?.held ?? 0;
        return sum + Math.max(0, Math.min(Number(o.quantity) || 0, own[j]?.free ?? 0) - held);
      }, 0);
      return { ...c, free: Math.max(0, c.free - taken) };
    });
  };
  // the rows' figures as seen, and as they are now (asked about at Next)
  const currents = currentsOf(catalog);
  const fresh = currentsOf(liveCatalog, true);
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
  // what a pick stands for, to tell two rows apart: its product (a brand picked), or any brand of the pack size (also
  // that product when only one brand has the size: then it's the same thing). Two rows sharing a key are the same
  // twice; a brand's pack size and any brand of that size (more than one brand has it) may both be on the order
  function keysOf(pick: RowPick): string[] {
    if (!pick.subCategoryId || !pick.pack) return [];
    const ids = catalog.productIds(pick);
    if (pick.groupKey) return ids[0] ? [`p:${ids[0]}`] : [];
    return [`${pick.subCategoryId}|any|${pick.pack}`, ...(ids.length === 1 ? [`p:${ids[0]}`] : [])];
  }
  // each row's keys (a row already on the order: as it was ordered)
  const keyed = rows.map((r): string[] => {
    if (!r.fixed) return keysOf(r);
    const k = r.fixed.sameKey;
    const at = k.indexOf("|any|");
    if (at === -1) return [k];
    return [
      k,
      ...keysOf({
        categoryId: null,
        subCategoryId: k.slice(0, at),
        groupKey: null,
        pack: k.slice(at + 5),
      }).slice(1),
    ];
  });

  // what row i may still pick: nothing another row already has. A pack size another row has is gone from Pack size;
  // a brand with none left, Any brand with none left, a sub-category with neither, a category with no sub-category left
  // are gone from their dropdowns (one added on the order always stays)
  function choicesFor(i: number) {
    const blocked = new Set(keyed.flatMap((k, j) => (j === i ? [] : k)));
    const free = (pick: RowPick) => !keysOf(pick).some((k) => blocked.has(k));
    const packs = (pick: RowPick) =>
      catalog.packs(pick).filter((p) => free({ ...pick, pack: p.id }));
    // (none when the sub-category has one brand: Any brand would only be that brand. Only brands already made count:
    // one added on a purchase order's row isn't in Any brand until the order is saved)
    const anyOpen = (sub: string | null) =>
      catalog.brands(sub).filter((b) => !b.id.startsWith(DRAFT)).length > 1 &&
      packs({ categoryId: null, subCategoryId: sub, groupKey: null, pack: null }).length > 0;
    const brands = (sub: string | null) =>
      catalog
        .brands(sub)
        .filter(
          (b) =>
            packs({ categoryId: null, subCategoryId: sub, groupKey: b.id, pack: null }).length > 0,
        );
    const subOpen = (sub: string) => isNewName(sub) || anyOpen(sub) || brands(sub).length > 0;
    const subCategories = (cat: string | null) =>
      catalog.subCategories(cat).filter((s) => subOpen(s.id));
    const categories = catalog.categories.filter(
      (c) => isNewName(c.id) || subCategories(c.id).length > 0,
    );
    return { categories, subCategories, brands, anyOpen, packs };
  }
  // a row under a category or sub-category added on the order: no brand there yet to stand in for, so one is needed;
  // so too when every pack size of any brand is on other rows already (only a brand's are left)
  const brandNeeded = (r: OrderRow) => {
    if (r.subCategoryId === null) return false;
    if (isNewName(r.subCategoryId) || (r.categoryId !== null && isNewName(r.categoryId)))
      return true;
    const i = rows.findIndex((x) => x.key === r.key);
    return !r.fixed && !choicesFor(i).anyOpen(r.subCategoryId);
  };
  function problemsOf(r: OrderRow, i: number) {
    const c = currents[i];
    const qty = Number(r.quantity) || 0;
    const fixed = r.fixed !== null;
    return {
      category: !fixed && r.categoryId === null,
      subCategory: !fixed && r.subCategoryId === null,
      // (a category or sub-category added on the order has no Any brand: its brand is needed)
      brand: !fixed && brandNeeded(r) && r.groupKey === null,
      pack: !fixed && r.pack === null,
      quantity: qty < 1,
      gst: !fixed && c != null && c.gst === null,
      // (the same brand twice, or any brand twice. Any brand beside the one brand left of its size, the others deleted or
      // made inactive since they were picked, is no mistake: only picking that anew is stopped, by choicesFor)
      twice: keyed.some((k, j) => j < i && k[0] !== undefined && k[0] === keyed[i]![0]),
    };
  }
  const problems = rows.map(problemsOf);
  // a row's product added on this order (shown as New)
  const isNew = (i: number) => isDraft(currents[i]?.productId);
  // one no row uses any more (its row removed or picked again) goes: nothing added on the order lingers
  useEffect(() => {
    const used = new Set(rows.map((r) => catalog.current(r)?.productId));
    if (drafts.some((x) => !used.has(`${DRAFT}${x.id}`)))
      setDrafts((all) => all.filter((x) => used.has(`${DRAFT}${x.id}`)));
    // (on a row's change only)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);

  // a row's + Category / + Sub-category / + Brand / + Pack size (a purchase order's): Add product's popup for that level.
  // A name's Add picks it on the row at once (nothing saved; the levels under it are added from their own dropdowns);
  // the pack size's Add keeps the product on the order, made when it's saved
  type AddStep = "category" | "sub" | "brand" | "pack";
  type AddDraft = Partial<
    Pick<
      DraftProduct,
      "categoryId" | "categoryName" | "subCategoryId" | "subCategoryName" | "brand" | "name"
    >
  >;
  // (`edit`: the row's pen, the name added there changed)
  const [adding, setAdding] = useState<{
    key: string;
    step: AddStep;
    draft: AddDraft;
    edit?: boolean;
  } | null>(null);
  const startEdit = (key: string, step: AddStep) => setAdding({ key, step, draft: {}, edit: true });
  // a product kept on the order, by its pack size's id
  const draftOf = (productId: string | null) => {
    const x = drafts.find((y) => `${DRAFT}${y.id}` === productId);
    return x ? { productId: `${DRAFT}${x.id}`, d: x.d } : null;
  };
  // the pen's Save on a pack size added: the same product kept, with the new pack size; every row that picked it moves
  // to it (its price and quantity kept)
  function changeDraftPack(
    pack: Pick<DraftProduct, "packSizeCode" | "packSize" | "packCount" | "gstPercent">,
  ) {
    const a = adding!;
    setAdding(null);
    const i = rows.findIndex((r) => r.key === a.key);
    const kept = draftOf(currents[i]?.productId ?? null);
    if (!kept) return;
    const r = rows[i]!;
    setDrafts((all) =>
      all.map((x) => (`${DRAFT}${x.id}` === kept.productId ? { ...x, d: { ...x.d, ...pack } } : x)),
    );
    setRows((all) =>
      all.map((x) =>
        x.groupKey === r.groupKey && x.pack === r.pack ? { ...x, pack: packKey(pack) } : x,
      ),
    );
  }
  // the pen's Save: the name added changed wherever it's used (the rows and the products kept on the order), the row's
  // other picks, price and quantity kept
  function renameAdded(typed: string) {
    const a = adding!;
    setAdding(null);
    const name = typed.trim().replace(/\s+/g, " ").toLowerCase();
    const r = rows.find((x) => x.key === a.key)!;
    if (a.step === "category") {
      const was = r.categoryId!;
      const now = newNameId(name);
      setRows((all) => all.map((x) => (x.categoryId === was ? { ...x, categoryId: now } : x)));
      setDrafts((all) =>
        all.map((x) =>
          x.d.categoryId === was ? { ...x, d: { ...x.d, categoryId: now, categoryName: name } } : x,
        ),
      );
    } else if (a.step === "sub") {
      const was = r.subCategoryId!;
      const now = newNameId(name);
      setRows((all) =>
        all.map((x) =>
          x.subCategoryId === was
            ? {
                ...x,
                subCategoryId: now,
                groupKey: x.groupKey?.startsWith(`${DRAFT}${was}|`)
                  ? `${DRAFT}${now}|${x.groupKey.slice(`${DRAFT}${was}|`.length)}`
                  : x.groupKey,
              }
            : x,
        ),
      );
      setDrafts((all) =>
        all.map((x) =>
          x.d.subCategoryId === was
            ? { ...x, d: { ...x.d, subCategoryId: now, subCategoryName: name } }
            : x,
        ),
      );
    } else if (isNewBrand(r.groupKey)) {
      // a brand with no pack size yet: only its key
      setRows((all) =>
        all.map((x) => (x.key === a.key ? { ...x, groupKey: `${NEW_BRAND}${name}` } : x)),
      );
    } else {
      // a brand kept with its pack sizes: the products' brand, and the key the rows pick it by
      const group = allProducts.find((g) => g.key === r.groupKey)!;
      const now = `${DRAFT}${group.subCategoryId}|${name}|${group.name ?? ""}`;
      setRows((all) => all.map((x) => (x.groupKey === r.groupKey ? { ...x, groupKey: now } : x)));
      setDrafts((all) =>
        all.map((x) =>
          x.d.subCategoryId === group.subCategoryId &&
          x.d.brand === group.brand &&
          x.d.name === group.name
            ? { ...x, d: { ...x.d, brand: name } }
            : x,
        ),
      );
    }
  }
  function startAdd(key: string, step: AddStep) {
    const r = rows.find((x) => x.key === key)!;
    const group =
      r.groupKey && !isNewBrand(r.groupKey)
        ? allProducts.find((g) => g.key === r.groupKey)
        : undefined;
    const category = {
      categoryId: r.categoryId!,
      categoryName: catalog.categoryName(r.categoryId).toLowerCase(),
    };
    const sub = {
      subCategoryId: r.subCategoryId!,
      subCategoryName: catalog.subCategoryName(r.categoryId, r.subCategoryId).toLowerCase(),
    };
    // (a brand added on the row: its name from its key)
    const brand = isNewBrand(r.groupKey)
      ? { brand: r.groupKey!.slice(NEW_BRAND.length), name: null }
      : { brand: group?.brand ?? "", name: group?.name ?? null };
    const draft: AddDraft =
      step === "category"
        ? {}
        : step === "sub"
          ? category
          : step === "brand"
            ? { ...category, ...sub }
            : { ...category, ...sub, ...brand };
    setAdding({ key, step, draft });
  }
  // a name's Add (category, sub-category, brand): picked on the row, as a pick from the dropdown is (what's under it
  // cleared), and the popup closes
  function addPicked(patch: Partial<RowPick>) {
    const a = adding!;
    setAdding(null);
    pick(a.key, patch);
  }
  const closeAdd = () => setAdding(null);
  // the pack size's Add: the product kept on the order and picked on the row
  function keepDraft(d: DraftProduct) {
    const a = adding!;
    setAdding(null);
    const id = crypto.randomUUID();
    setDrafts((all) => [...all, { id, d }]);
    const brand = allProducts.find(
      (g) =>
        g.subCategoryId === d.subCategoryId && g.brand === d.brand && (g.name ?? null) === d.name,
    );
    setRows((all) =>
      all.map((r) =>
        r.key === a.key
          ? {
              ...r,
              categoryId: d.categoryId,
              subCategoryId: d.subCategoryId,
              groupKey: brand?.key ?? `${DRAFT}${d.subCategoryId}|${d.brand}|${d.name ?? ""}`,
              pack: packKey(d),
              // (no price known yet)
              priceGst: "",
            }
          : r,
      ),
    );
    // (an Any brand row of the same size: asked, as a pick is)
    askOverlap(a.key, {
      categoryId: d.categoryId,
      subCategoryId: d.subCategoryId,
      groupKey: brand?.key ?? `${DRAFT}${d.subCategoryId}|${d.brand}|${d.name ?? ""}`,
      pack: packKey(d),
    });
  }
  // the bin beside the pen on one added on the row (category, sub-category, brand or pack size): taken off the row with
  // everything under it (and the price and quantity), so its + comes back; a product kept on the order for it goes
  // once no row uses it
  function removeAdded(key: string, level: "category" | "sub" | "brand" | "pack") {
    const clear =
      level === "category"
        ? { categoryId: null, subCategoryId: null, groupKey: null, pack: null }
        : level === "sub"
          ? { subCategoryId: null, groupKey: null, pack: null }
          : level === "brand"
            ? { groupKey: null, pack: null }
            : { pack: null };
    setRows((all) =>
      all.map((r) =>
        r.key === key ? { ...r, ...clear, priceGst: "", quantity: "" } : r,
      ),
    );
  }
  const rowOk = (i: number) => !Object.values(problems[i]!).some(Boolean);

  // change a row's picks: a pick clears every pick under it (and the price and quantity, which were for the old pick); the price
  // with GST fills in when the row has one price (a brand, or every brand at the same price), until it's typed; a lone
  // sub-category, brand or pack size is picked by itself
  function pick(key: string, patch: Partial<RowPick>) {
    const i = rows.findIndex((r) => r.key === key);
    const r = rows[i];
    // (a row already on the order isn't picked again; the same choice picked again changes nothing)
    if (!r || r.fixed) return;
    if ((Object.keys(patch) as (keyof RowPick)[]).every((k) => r[k] === patch[k])) return;
    // (only what's left for this row: nothing another row has)
    const left = choicesFor(i);
    let next: OrderRow = { ...r, ...patch };
    if ("categoryId" in patch) next = { ...next, subCategoryId: null, groupKey: null, pack: null };
    if ("subCategoryId" in patch) next = { ...next, groupKey: null, pack: null };
    if ("groupKey" in patch) next = { ...next, pack: null };
    // only one sub-category, brand or pack size to choose from: picked by itself, so the next row shows (a brand only
    // when the user didn't just pick Any brand)
    if (next.categoryId && !next.subCategoryId) {
      const subs = left.subCategories(next.categoryId);
      if (subs.length === 1) next.subCategoryId = subs[0]!.id;
    }
    // (also when there's no Any brand: one brand in the sub-category, or nothing of any brand left)
    if (
      next.subCategoryId &&
      next.groupKey === null &&
      !("groupKey" in patch && left.anyOpen(next.subCategoryId))
    ) {
      const brands = left.brands(next.subCategoryId);
      if (brands.length === 1) next.groupKey = brands[0]!.id;
    }
    if (next.subCategoryId && !next.pack) {
      const packs = left.packs(next);
      if (packs.length === 1) next.pack = packs[0]!.id;
    }
    // every pick clears what's under it: the price and the quantity too
    next = { ...next, priceGst: "", quantity: "" };
    // (any brand: no price)
    const c = catalog.current(next);
    // (a sale order's only: a purchase order's New price is left for the price agreed, its Current showing the last)
    if (sale && c && next.groupKey !== null && c.low !== null) next.priceGst = String(c.low);
    setRows((all) => all.map((x) => (x.key === key ? next : x)));
    // a pack size just picked that another row of the sub-category has too, with Any brand on one of them: asked
    // whether to add it (two brands picked are never asked)
    if (next.pack && (next.pack !== r.pack || next.groupKey !== r.groupKey)) askOverlap(key, next);
  }
  // a pack size just set on a row (picked, or added on a purchase order's row) that another row of the sub-category
  // has too, with Any brand on one of them: asked whether to add it (two brands picked are never asked)
  function askOverlap(key: string, next: RowPick) {
    if (!next.pack) return;
    {
      const others = rows
        .map((o, j) => ({ o, j }))
        .filter(
          ({ o }) =>
            o.key !== key &&
            o.subCategoryId === next.subCategoryId &&
            o.pack === next.pack &&
            (anyBrand(o) || next.groupKey === null),
        );
      if (others.length > 0)
        setAskingOverlap({
          key,
          name: `${catalog.subCategoryName(next.categoryId, next.subCategoryId)} ${packKeyLabel(next.pack)}`,
          rows: others.map(({ o }) => ({
            key: o.key,
            ...namesOf(o),
            quantity: Number(o.quantity) || 0,
          })),
        });
    }
  }
  // the overlap asked about: the row just picked, its sub-category and pack size, and the other rows that have it
  const [askingOverlap, setAskingOverlap] = useState<{
    key: string;
    name: string;
    rows: {
      key: string;
      category: string;
      sub: string;
      brand: string;
      pack: string;
      quantity: number;
    }[];
  } | null>(null);
  // Yes keeps the pick; No, remove takes the row away, a new empty row (open) in its place
  function answerOverlap(yes: boolean) {
    const a = askingOverlap;
    setAskingOverlap(null);
    if (!a || yes) return;
    const fresh = newRow();
    setRows((all) => all.map((x) => (x.key === a.key ? fresh : x)));
    setOpenKeys((ks) => ks.map((k) => (k === a.key ? fresh.key : k)));
    setRowTried((ks) => ks.filter((k) => k !== a.key));
  }
  const setPrice = (key: string, v: string) =>
    setRows((all) => all.map((r) => (r.key === key ? { ...r, priceGst: v } : r)));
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
  // the rows asked about: each with its category, sub-category, brand (Any brand: none) and pack size, the quantity
  // and how many are free
  const askingRows = (asking?.keys ?? []).map((key) => {
    const i = rows.findIndex((r) => r.key === key);
    const r = rows[i]!;
    return {
      key,
      category: catalog.categoryName(r.categoryId),
      sub: catalog.subCategoryName(r.categoryId, r.subCategoryId),
      brand: namesOf(r).brand,
      pack: r.pack ? packKeyLabel(r.pack) : "",
      quantity: Number(r.quantity) || 0,
      free: currents[i]?.free ?? 0,
    };
  });
  // a price below what a pack costs us (a brand picked): asked about (No / Yes) before it folds or the stage moves on,
  // as a sale's product details card asks; a yes holds for that price only
  const [lossOk, setLossOk] = useState<Record<string, string>>({});
  // (a purchase order's price is what we pay: never asked)
  const belowCost = (r: OrderRow, i: number, accepted: string[] = []) => {
    const c = currents[i];
    return (
      sale &&
      c?.cost != null &&
      !unpriced(r) &&
      figures[i]!.rate < Math.round(c.cost * 100) &&
      lossOk[r.key] !== r.priceGst &&
      !accepted.includes(r.key)
    );
  };
  const [askingLoss, setAskingLoss] = useState<{
    key: string;
    then: (accepted: string) => void;
  } | null>(null);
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
    // (closed first: going on may ask about the next row)
    setAskingLoss(null);
    if (yes) {
      setLossOk((all) => ({ ...all, [key]: rows.find((r) => r.key === key)!.priceGst }));
      askingLoss.then(key);
    } else openToo(key);
  }
  // go on, or first ask about the rows (of `keys`) priced below cost (one at a time), then those ordered at more than
  // what's free
  function checkRows(keys: string[], then: () => void, accepted: string[] = []) {
    const low = rows.find((r, i) => keys.includes(r.key) && belowCost(r, i, accepted));
    if (low)
      return setAskingLoss({ key: low.key, then: (k) => checkRows(keys, then, [...accepted, k]) });
    unlessTooMany(keys, then);
  }
  // go on, or first ask about the rows (of `keys`) ordered at more than what's free, together with the other rows of
  // the same sub-category and pack size (an Any brand row and a brand row share stock: one's change moves the other)
  // (one popup per row, one after another: Yes, order goes on to the next; Go back stops there)
  function unlessTooMany(keys: string[], then: () => void, accepted: string[] = []) {
    const picked = rows.filter((r) => keys.includes(r.key));
    const shares = (r: OrderRow) =>
      picked.some(
        (p) =>
          p.subCategoryId !== null &&
          p.pack !== null &&
          p.subCategoryId === r.subCategoryId &&
          p.pack === r.pack,
      );
    const big = rows.find(
      (r, i) => (keys.includes(r.key) || shares(r)) && !accepted.includes(r.key) && tooMany(r, i),
    );
    if (!big) return then();
    setAsking({ keys: [big.key], then: () => unlessTooMany(keys, then, [...accepted, big.key]) });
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
    const bad = rows.findIndex((_, j) => !rowOk(j));
    if (bad !== -1) {
      openToo(rows[bad]!.key);
      return markTried(rows[bad]!.key);
    }
    checkRows(openKeys, openNewRow);
  }
  function openNewRow() {
    const row = newRow();
    setRows((all) => [...all, row]);
    setOpenKeys([row.key]);
    setRowTried([]);
  }
  // the up arrow: the row folds once it's whole (else it shows what's missing), after the same questions as + Product
  // (a price below cost, far more than is free); other open rows stay open
  function foldRow(key: string) {
    const i = rows.findIndex((r) => r.key === key);
    if (i !== -1 && !rowOk(i)) return markTried(key);
    checkRows([key], () => {
      setOpenKeys((ks) => ks.filter((k) => k !== key));
      setRowTried((ks) => ks.filter((k) => k !== key));
    });
  }
  // a folded row opened: the row being filled stays open beside it while it has something missing (the latest such
  // one); every other open row folds
  const unfinished = (key: string) => {
    const i = rows.findIndex((r) => r.key === key);
    return i !== -1 && !rowOk(i);
  };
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
    products: rows.length > 0 && rows.every((_, i) => rowOk(i)),
    party: picked !== null || (mobileOk(phone) && name.trim() !== "" && !match),
  };
  const [at, setAt] = useState<SaleOrderStep>("products");
  // Edit has the Products stage only (the customer stays)
  const steps: SaleOrderStep[] = edit ? ["products"] : STEPS;
  const index = steps.indexOf(at);
  const reachable = (s: SaleOrderStep) =>
    s === "products" ||
    (complete.products && !rows.some(tooMany) && !rows.some((r, i) => belowCost(r, i)));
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
        openToo(rows[bad]!.key);
        markTried(rows[bad]!.key);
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
    // the products stage: first each row whose stock or price changed meanwhile, then the rows' own questions (below
    // cost, more than is free) with the figures as they are now
    if (at === "products") afterChanges("next");
    else then();
  }
  // first every row's Current turns to now's figures (stock and prices as they are now); then each row whose stock or
  // price changed is asked about, one at a time; then the rows' own questions run before going on (Next: the next
  // stage; Edit's Save: the edit is sent)
  function afterChanges(go: "next" | "save") {
    const list = changesNow();
    if (products) setSeen({ products, lastPrices: lastPrices ?? [] });
    // (Edit: each row already on the order takes its line as it is now: what went out meanwhile, what it holds back)
    if (liveLines)
      setRows((all) =>
        all.map((r) => {
          const l = liveLine(r);
          if (!r.fixed || !l) return r;
          return {
            ...r,
            fixed: { ...r.fixed, gone: Math.max(0, l.moved - r.fixed.moved), held: l.held ?? 0 },
          };
        }),
      );
    askChanges(list, () => setRecheck((n) => ({ n: n.n + 1, go })));
  }
  const [recheck, setRecheck] = useState<{ n: number; go: "next" | "save" }>({ n: 0, go: "next" });
  useEffect(() => {
    if (recheck.n)
      checkRows(
        rows.map((r) => r.key),
        recheck.go === "next" ? () => show(steps[index + 1]!) : () => void sendEdit(),
      );
    // (on Next or Save only)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recheck]);

  // what changed for the rows since they were seen: Edit, what of a row went out (came in) meanwhile, of what was left
  // to; free stock that went (a sale order's; only when a row now wants more than is free; not for a row that went out,
  // asked about already); and the price with GST (a row with a price: a sale order's selling price, a purchase order's
  // last purchase price)
  // (`names`: the row as it read when asked, for a product that's gone from the dropdowns since)
  type Change = {
    key: string;
    kind: "inactive" | "dispatch" | "stock" | "price";
    was: number;
    now: number;
    yours: number;
    names?: ReturnType<typeof namesOf>;
  };
  // a row whose product (each of them, for any brand) was made inactive on the products page meanwhile: no order can
  // take it, so it's asked about first and nothing else of it is
  // (the form's products are only the active ones, so one switched off is gone from them: it was there while the form was
  // open, and isn't now. One added on the order was never there, so it's never asked about)
  const wasActive = useRef(new Set<string>());
  useEffect(() => {
    for (const g of products ?? [])
      for (const p of g.packs) if (p.isActive) wasActive.current.add(p.productId);
  }, [products]);
  const switchedOff = (id: string) =>
    wasActive.current.has(id) &&
    !products?.some((g) => g.packs.some((p) => p.productId === id && p.isActive));
  const madeInactive = (r: OrderRow) => {
    const ids = r.fixed ? (r.fixed.productId ? [r.fixed.productId] : []) : catalog.productIds(r);
    return ids.length > 0 && ids.every(switchedOff);
  };
  function changesNow(): Change[] {
    const off = rows
      .filter(madeInactive)
      .map((r): Change => ({
        key: r.key,
        kind: "inactive",
        was: 0,
        now: 0,
        yours: 0,
        names: namesOf(r),
      }));
    const isOff = (key: string) => off.some((c) => c.key === key);
    const now = rows.flatMap((r) => {
      const out: Change[] = [];
      if (isOff(r.key)) return out;
      const qty = Number(r.quantity) || 0;
      const l = liveLine(r);
      if (r.fixed && l) {
        const gone = Math.max(0, l.moved - r.fixed.moved - r.fixed.gone);
        const was = r.fixed.left - r.fixed.gone;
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
      const yours = parseAmount(r.priceGst) ?? 0;
      // (a price changed on the products page, now different from the price entered)
      if (
        !anyBrand(r) &&
        yours > 0 &&
        a.low !== null &&
        b.low !== null &&
        a.low !== b.low &&
        yours !== b.low
      )
        out.push({ key: r.key, kind: "price", was: a.low, now: b.low, yours });
      return out;
    });
    // (row by row: each row's changes together, in the rows' order)
    const order = (c: Change) => rows.findIndex((r) => r.key === c.key);
    const found = [...off, ...now, ...more].sort((x, y) => order(x) - order(y));
    // (and those not asked yet when a Yes stopped the last round: still asked, while they still hold — the row there,
    // its quantity still over what's free, or its price still the one typed)
    const left = leftover.filter((c) => {
      const r = rows.find((x) => x.key === c.key);
      if (!r || found.some((x) => x.key === c.key && x.kind === c.kind)) return false;
      if (c.kind === "dispatch" || c.kind === "inactive") return true;
      return c.kind === "stock"
        ? (Number(r.quantity) || 0) > c.now
        : (parseAmount(r.priceGst) ?? 0) === c.yours;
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
    // (a price: only Current shows the new one; New stays as it was, typed or filled in, for the user to change)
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
      ? problems.some((p) => p.gst)
        ? t("rows.gstDiffers")
        : problems.some((p) => p.twice)
          ? t("rows.twice")
          : t("rows.fill")
      : t(sale ? "missing.party" : "missing.partySupplier");

  // leaving with something entered asks first (not after a save, which goes on to its own page)
  // (Edit: anything changed from the order)
  const shape = (list: OrderRow[]) =>
    JSON.stringify(list.map((r) => [r.key, r.pack, r.groupKey, r.priceGst, r.quantity]));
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

  // a product added on a row (a purchase order's): sent to be made with the order
  const newProductOf = (productId: string | null) => {
    const d = drafts.find((x) => `${DRAFT}${x.id}` === productId)?.d;
    return d
      ? {
          ...categoryInput(d.categoryId, d.subCategoryId),
          brand: d.brand,
          ...(d.name ? { name: d.name } : {}),
          packs: [
            {
              packSizeCode: d.packSizeCode,
              packSize: d.packSize,
              packCount: d.packCount,
              gstPercent: d.gstPercent,
            },
          ],
        }
      : null;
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
      // a purchase order: the supplier picked, or a name and phone kept on the order
      if (!sale) {
        const order = await saveOrder({
          saveKey,
          partyId: picked?.referenceId ?? null,
          supplier: picked ? null : { name: name.trim(), phone },
          expectedDeliveryDate: null,
          // (no discount on a purchase order)
          lines: lines.map((l) => {
            const newProduct = newProductOf(l.productId);
            return {
              productId: newProduct ? null : l.productId,
              open: l.open,
              newProduct,
              quantity: l.quantity,
              rateBeforeGst: l.rateBeforeGst,
            };
          }),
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
  const cancelOrder = useCancelOrder(kind, edit?.id ?? "");
  const orderPage = () => router.replace(`/order/${kind}/${edit!.id}`);
  function saveEdit() {
    if (rows.length === 0) return setAskCancel(true);
    if (!complete.products) return guide();
    afterChanges("save");
  }
  async function sendEdit() {
    setSaving(true);
    setSaveError(null);
    // a row already on the order: its id, how many are still to go out (or come in) and its price; a new one as when
    // made (a product added on the row, a purchase order's: sent to be made with the edit)
    const lines = rows.map((r, i) => {
      const rateBeforeGst = unpriced(r) ? null : figures[i]!.rate / 100;
      const quantity = Number(r.quantity);
      if (r.fixed) return { lineId: r.fixed.lineId, quantity, rateBeforeGst };
      const c = currents[i]!;
      const newProduct = sale ? null : newProductOf(c.productId);
      return {
        productId: newProduct ? null : c.productId,
        open: c.productId ? null : { subCategoryId: r.subCategoryId!, ...packParts(r.pack!) },
        ...(sale ? {} : { newProduct }),
        quantity,
        rateBeforeGst,
      };
    });
    try {
      if (sale) await updateSaleOrder({ id: edit!.id, lines });
      else await updateOrder({ id: edit!.id, lines });
      if (from) from.saved();
      else orderPage();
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
    choicesFor,
    rows,
    isOpen,
    openRow,
    addRow,
    removeRow,
    foldRow,
    isNew,
    brandNeeded,
    allProducts,
    adding,
    startAdd,
    addPicked,
    startEdit,
    removeAdded,
    renameAdded,
    draftOf,
    changeDraftPack,
    closeAdd,
    keepDraft,
    pick,
    changeRow,
    answerChange,
    removeInactive,
    askingOverlap,
    answerOverlap,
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
    back,
    askBack,
    answerBack,
    sale,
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
