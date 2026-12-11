import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ProductGroup } from "../../product/products/product-tile";

// ---- the outside world the form reads, faked: the products (changed by a test to act as a live update), routing,
// words (the key itself), the leave guard, phone matches, cancelling, card moves

const data = {
  products: [] as ProductGroup[],
  // what a pack last came in at (a purchase order's Current price)
  lastPrices: [] as { productId: string; priceAfterGst: number }[],
  updateSaleOrder: vi.fn(async (input: unknown) => void input),
};

vi.mock("~/providers/purchase-order", () => ({
  usePurchaseOrderData: () => ({
    products: data.products,
    loading: false,
    loadFailed: false,
    retryLoad: () => {},
    lastPrices: data.lastPrices,
    saveOrder: vi.fn(),
    saveSaleOrder: vi.fn(),
    updateOrder: vi.fn(),
    updateSaleOrder: data.updateSaleOrder,
    saving: false,
    saved: false,
  }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock("next-intl", () => ({ useTranslations: () => (k: string) => k }));
vi.mock("~/lib/use-leave-guard", () => ({ useLeaveGuard: () => ({ dialog: null }) }));
vi.mock("../pickers/party-finder", () => ({ useAnyPartyPhoneMatches: () => [] }));
vi.mock("~/providers/orders", () => ({ useCancelOrder: () => ({ cancel: vi.fn(), cancelling: false }) }));
vi.mock("../shared/card-steps", () => ({ moveCard: (f: () => void) => f(), useCardHistory: () => () => {} }));
vi.mock("~/providers/categories", () => ({
  newNameId: (n: string) => `new:${n}`,
  isNewName: (id: string) => id.startsWith("new:"),
  newName: (id: string) => id.slice(4),
  categoryInput: () => ({}),
}));
vi.mock("../order/new/state", () => ({
  // (the real one's sum, for a price with GST typed)
  lineFigures: (line: { priceGst: string; quantity: string }, _p: number, gst: number | null) => {
    const g = gst ?? 0;
    const rate = Math.round(((Number(line.priceGst) || 0) * 100 * 100) / (100 + g));
    const value = rate * (Number(line.quantity) || 0);
    const tax = Math.round((value * g) / 100);
    return { rate, value, tax, total: value + tax };
  },
}));
vi.mock("../../product/products/product-tile", () => ({
  productTitle: (g: { brand: string; name: string | null }) => (g.name ? `${g.brand} ${g.name}` : g.brand),
}));

const { useSaleOrderState } = await import("./state");

// ---- the catalogue: Rice › Sona Masoori with India Gate (25 kg: 40 free, ₹1,200) and Daawat (25 kg: 100 free,
// 10 kg: 50 free); Rice › Basmati with one brand, Kohinoor, and one pack size (5 kg)

let n = 0;
const pack = (size: number, free: number, price: number) => ({
  productId: `p${++n}`,
  packSizeCode: "KGS",
  packSize: size,
  packCount: 1,
  hsn8Digit: null,
  quantity: free,
  reservedQuantity: 0,
  unreservedQuantity: free,
  quantitySold: 0,
  priceAfterGst: price,
  priceBeforeGst: price,
  gstPercent: 5,
  weightedAverageCost: 1,
  imageUrl: null,
  isActive: true,
});
const group = (key: string, sub: string, brand: string, packs: ReturnType<typeof pack>[]) =>
  ({
    key,
    categoryId: "rice",
    categoryName: "rice",
    subCategoryId: sub,
    subCategoryName: sub === "sona" ? "sona masoori" : "basmati",
    brand,
    name: null,
    hsn4Digit: null,
    imageUrl: null,
    packs,
  }) as unknown as ProductGroup;

function catalogue(igFree = 40, igPrice = 1200) {
  n = 0;
  return [
    group("ig", "sona", "india gate", [pack(25, igFree, igPrice)]),
    group("dw", "sona", "daawat", [pack(25, 100, 1100), pack(10, 50, 500)]),
    group("kh", "basmati", "kohinoor", [pack(5, 30, 600)]),
  ];
}
const K25 = "25|KGS|1";
const K10 = "10|KGS|1";

// the form, started fresh
function form() {
  const hook = renderHook(() => useSaleOrderState({ onDiscard: () => {} }));
  // (the products are copied once they come)
  hook.rerender();
  return hook;
}
type Form = ReturnType<typeof form>;
const s = (f: Form) => f.result.current;
const rowKey = (f: Form, i: number) => s(f).rows[i]!.key;
function fill(f: Form, i: number, pick: { sub: string; brand: string | null; pack: string; qty?: string }) {
  const key = rowKey(f, i);
  act(() => s(f).pick(key, { categoryId: "rice" }));
  act(() => s(f).pick(key, { subCategoryId: pick.sub }));
  if (s(f).rows[i]!.groupKey !== pick.brand) act(() => s(f).pick(key, { groupKey: pick.brand }));
  if (s(f).rows[i]!.pack !== pick.pack) act(() => s(f).pick(key, { pack: pick.pack }));
  if (pick.qty) act(() => s(f).setQuantity(key, pick.qty!));
}
// + Product when the open rows are whole (asks nothing here)
const addRow = (f: Form) => act(() => s(f).addRow());

beforeEach(() => {
  data.products = catalogue();
  data.lastPrices = [];
  data.updateSaleOrder.mockClear();
});

describe("no product twice", () => {
  it("a brand's pack size on one row is not offered on another", () => {
    const f = form();
    fill(f, 0, { sub: "sona", brand: "ig", pack: K25, qty: "5" });
    addRow(f);
    const left = s(f).choicesFor(1);
    // India Gate's only pack size is taken: India Gate isn't offered; Daawat still is
    expect(left.brands("sona").map((b) => b.id)).toEqual(["dw"]);
  });

  it("a sub-category with one brand has no Any brand, and its brand is picked by itself", () => {
    const f = form();
    act(() => s(f).pick(rowKey(f, 0), { categoryId: "rice" }));
    act(() => s(f).pick(rowKey(f, 0), { subCategoryId: "basmati" }));
    expect(s(f).choicesFor(0).anyOpen("basmati")).toBe(false);
    expect(s(f).rows[0]!.groupKey).toBe("kh");
    expect(s(f).rows[0]!.pack).toBe("5|KGS|1");
  });

  it("a sub-category whose one brand and one pack size are on a row is gone from the next row", () => {
    const f = form();
    fill(f, 0, { sub: "basmati", brand: "kh", pack: "5|KGS|1", qty: "2" });
    addRow(f);
    expect(s(f).choicesFor(1).subCategories("rice").map((x) => x.id)).toEqual(["sona"]);
  });

  it("Any brand of a size twice is not offered", () => {
    const f = form();
    fill(f, 0, { sub: "sona", brand: null, pack: K25, qty: "5" });
    addRow(f);
    const packs = s(f).choicesFor(1).packs({ categoryId: "rice", subCategoryId: "sona", groupKey: null, pack: null });
    expect(packs.map((p) => p.id)).toEqual([K10]);
  });
});

describe("Any brand beside a brand of the same pack size", () => {
  it("asks first, listing the other row", () => {
    const f = form();
    fill(f, 0, { sub: "sona", brand: null, pack: K25, qty: "5" });
    addRow(f);
    fill(f, 1, { sub: "sona", brand: "ig", pack: K25 });
    expect(s(f).askingOverlap?.rows).toHaveLength(1);
    expect(s(f).askingOverlap?.rows[0]).toMatchObject({ brand: "", quantity: 5 });
  });

  it("two brands of the same size are never asked", () => {
    const f = form();
    fill(f, 0, { sub: "sona", brand: "dw", pack: K25, qty: "5" });
    addRow(f);
    fill(f, 1, { sub: "sona", brand: "ig", pack: K25 });
    expect(s(f).askingOverlap).toBeNull();
  });

  it("No, remove puts a new empty row in its place", () => {
    const f = form();
    fill(f, 0, { sub: "sona", brand: null, pack: K25, qty: "5" });
    addRow(f);
    const was = rowKey(f, 1);
    fill(f, 1, { sub: "sona", brand: "ig", pack: K25 });
    act(() => s(f).answerOverlap(false));
    expect(s(f).rows).toHaveLength(2);
    expect(s(f).rows[1]!.key).not.toBe(was);
    expect(s(f).rows[1]!.categoryId).toBeNull();
    expect(s(f).isOpen(rowKey(f, 1))).toBe(true);
  });

  it("Any brand's free leaves out what the brand row takes, and follows it as it changes", () => {
    const f = form();
    fill(f, 0, { sub: "sona", brand: null, pack: K25, qty: "130" });
    expect(s(f).currents[0]!.free).toBe(140);
    addRow(f);
    fill(f, 1, { sub: "sona", brand: "ig", pack: K25, qty: "10" });
    act(() => s(f).answerOverlap(true));
    expect(s(f).currents[0]!.free).toBe(130);
    act(() => s(f).setQuantity(rowKey(f, 1), "40"));
    expect(s(f).currents[0]!.free).toBe(100);
    // (a brand row keeps its own brand's free)
    expect(s(f).currents[1]!.free).toBe(40);
  });
});

describe("more than is in stock", () => {
  it("asks one row at a time; Go back opens that row alone", () => {
    const f = form();
    fill(f, 0, { sub: "sona", brand: "ig", pack: K25, qty: "50" });
    // (a second card open beside it)
    act(() => s(f).addRow());
    expect(s(f).askingRows.map((r) => r.quantity)).toEqual([50]);
    act(() => s(f).answerTooMany(false));
    expect(s(f).rows).toHaveLength(1);
    expect(s(f).isOpen(rowKey(f, 0))).toBe(true);
  });

  it("checks rows of the same pack size together, each in its own popup", () => {
    const f = form();
    fill(f, 0, { sub: "sona", brand: null, pack: K25, qty: "130" });
    addRow(f);
    fill(f, 1, { sub: "sona", brand: "ig", pack: K25, qty: "45" });
    act(() => s(f).answerOverlap(true));
    act(() => s(f).foldRow(rowKey(f, 1)));
    // in row order: Any brand first (130 against what's left: 100), then India Gate over its own 40
    expect(s(f).askingRows[0]).toMatchObject({ quantity: 130, free: 100 });
    act(() => s(f).answerTooMany(true));
    expect(s(f).askingRows[0]).toMatchObject({ quantity: 45, free: 40 });
  });
});

describe("changing a pick clears what's under it", () => {
  it("category, sub-category, brand and pack size each reset the rest, quantity too", () => {
    const f = form();
    fill(f, 0, { sub: "sona", brand: "dw", pack: K10, qty: "3" });
    act(() => s(f).pick(rowKey(f, 0), { pack: K25 }));
    expect(s(f).rows[0]).toMatchObject({ pack: K25, quantity: "" });
    act(() => s(f).setQuantity(rowKey(f, 0), "3"));
    act(() => s(f).pick(rowKey(f, 0), { groupKey: "ig" }));
    // (India Gate has one pack size: picked by itself)
    expect(s(f).rows[0]).toMatchObject({ groupKey: "ig", pack: K25, quantity: "" });
    act(() => s(f).pick(rowKey(f, 0), { subCategoryId: "basmati" }));
    expect(s(f).rows[0]).toMatchObject({ subCategoryId: "basmati", groupKey: "kh", quantity: "" });
  });

  it("the same pick again changes nothing", () => {
    const f = form();
    fill(f, 0, { sub: "sona", brand: "dw", pack: K10, qty: "3" });
    act(() => s(f).pick(rowKey(f, 0), { categoryId: "rice" }));
    expect(s(f).rows[0]).toMatchObject({ subCategoryId: "sona", pack: K10, quantity: "3" });
  });
});

describe("two cards open at most", () => {
  it("an unfinished card stays open beside the one opened; a third swaps the second", () => {
    const f = form();
    fill(f, 0, { sub: "sona", brand: "dw", pack: K10, qty: "3" });
    addRow(f);
    fill(f, 1, { sub: "sona", brand: "ig", pack: K25, qty: "3" });
    addRow(f);
    // row 3 half filled, then rows 1 and 2 opened in turn
    act(() => s(f).pick(rowKey(f, 2), { categoryId: "rice" }));
    act(() => s(f).openRow(rowKey(f, 0)));
    expect([0, 1, 2].map((i) => s(f).isOpen(rowKey(f, i)))).toEqual([true, false, true]);
    act(() => s(f).openRow(rowKey(f, 1)));
    expect([0, 1, 2].map((i) => s(f).isOpen(rowKey(f, i)))).toEqual([false, true, true]);
  });
});

describe("stock and prices stay put until Next", () => {
  function twoRows() {
    const f = form();
    fill(f, 0, { sub: "sona", brand: "ig", pack: K25, qty: "30" });
    addRow(f);
    fill(f, 1, { sub: "sona", brand: "dw", pack: K10, qty: "5" });
    return f;
  }

  it("a live change doesn't move the rows' figures", () => {
    const f = twoRows();
    data.products = catalogue(20, 1250);
    f.rerender();
    expect(s(f).currents[0]).toMatchObject({ free: 40, low: 1200 });
  });

  it("Next turns every row to now's figures first, then asks about each change one at a time", () => {
    const f = twoRows();
    data.products = catalogue(20, 1250);
    f.rerender();
    act(() => s(f).next());
    // figures already now's
    expect(s(f).currents[0]).toMatchObject({ free: 20, low: 1250 });
    // stock first: 30 wanted, 20 free now (40 before)
    expect(s(f).changeRow).toMatchObject({ kind: "stock", was: 40, now: 20, yours: 30 });
    // No: keep the quantity, on to the price
    act(() => s(f).answerChange(true));
    expect(s(f).changeRow).toMatchObject({ kind: "price", was: 1200, now: 1250, yours: 1200 });
  });

  it("Yes on the stock opens that row alone; the price not asked yet is asked at the next Next", () => {
    const f = twoRows();
    data.products = catalogue(20, 1250);
    f.rerender();
    act(() => s(f).next());
    act(() => s(f).answerChange(false));
    expect(s(f).changeRow).toBeNull();
    expect([0, 1].map((i) => s(f).isOpen(rowKey(f, i)))).toEqual([true, false]);
    act(() => s(f).setQuantity(rowKey(f, 0), "20"));
    act(() => s(f).next());
    expect(s(f).changeRow).toMatchObject({ kind: "price", now: 1250 });
  });

  it("a stock drop that still covers the quantity isn't asked", () => {
    const f = twoRows();
    data.products = catalogue(35);
    f.rerender();
    act(() => s(f).next());
    expect(s(f).changeRow).toBeNull();
  });
});

describe("editing an order: nothing moves until Save", () => {
  // the order: India Gate 25 kg × 30 (holding 30, ₹1,200 agreed) and Daawat 10 kg × 5 (holding 5, ₹500), nothing out yet
  const line = (id: string, productId: string, size: number, brand: string, quantity: number, moved: number, held: number, price: number) => ({
    id,
    productId,
    subCategoryId: "sona",
    packSize: size,
    packSizeCode: "KGS",
    packCount: 1,
    category: "rice",
    subCategory: "sona masoori",
    title: brand,
    quantity,
    moved,
    held,
    gstRate: 5,
    rateBeforeGst: price / 1.05,
  });
  const order = (igOut = 0, igHeld = 30) => ({
    id: "o1",
    lines: [line("l1", "p1", 25, "india gate", 30, igOut, igHeld, 1200), line("l2", "p3", 10, "daawat", 5, 0, 5, 500)],
  });
  function editForm() {
    // (cast: only the fields the form reads)
    type Edit = Parameters<typeof useSaleOrderState>[0]["edit"];
    const hook = renderHook((p: { edit: unknown }) => useSaleOrderState({ onDiscard: () => {}, edit: p.edit as Edit }), {
      initialProps: { edit: order() as unknown },
    });
    hook.rerender({ edit: order() });
    return {
      hook,
      // a sale dispatching from this order while it's open
      dispatch: (out: number) => hook.rerender({ edit: order(out, 30 - out) }),
      // a live product change while it's open
      live: (igFree: number, igPrice: number) => {
        data.products = catalogue(igFree, igPrice);
        hook.rerender({ edit: order() });
      },
    };
  }
  const st = (h: { result: { current: ReturnType<typeof useSaleOrderState> } }) => h.result.current;

  it("a dispatch while editing doesn't move the rows", () => {
    const { hook, dispatch } = editForm();
    dispatch(10);
    expect(st(hook).rows[0]!.quantity).toBe("30");
    expect(st(hook).rows).toHaveLength(2);
  });

  it("Save asks about the dispatch (left 30 → 20); No keeps the quantity and saves", async () => {
    const { hook, dispatch } = editForm();
    dispatch(10);
    act(() => void st(hook).save());
    expect(st(hook).changeRow).toMatchObject({ kind: "dispatch", was: 30, now: 20, yours: 30 });
    act(() => st(hook).answerChange(true));
    await waitFor(() => expect(data.updateSaleOrder).toHaveBeenCalledTimes(1));
    expect(data.updateSaleOrder.mock.calls[0]![0]).toMatchObject({ id: "o1", lines: [{ lineId: "l1", quantity: 30 }, { lineId: "l2", quantity: 5 }] });
  });

  it("Yes opens that row and saves nothing; the next Save doesn't ask again", async () => {
    const { hook, dispatch } = editForm();
    dispatch(10);
    act(() => void st(hook).save());
    act(() => st(hook).answerChange(false));
    expect(st(hook).isOpen("l1")).toBe(true);
    expect(data.updateSaleOrder).not.toHaveBeenCalled();
    act(() => st(hook).setQuantity("l1", "20"));
    act(() => void st(hook).save());
    expect(st(hook).changeRow).toBeNull();
    await waitFor(() => expect(data.updateSaleOrder).toHaveBeenCalledTimes(1));
    expect(data.updateSaleOrder.mock.calls[0]![0]).toMatchObject({ lines: [{ lineId: "l1", quantity: 20 }, { lineId: "l2", quantity: 5 }] });
  });

  it("a price changed on the products page while editing is asked at Save", () => {
    const { hook, live } = editForm();
    live(40, 1250);
    expect(st(hook).currents[0]).toMatchObject({ low: 1200 });
    act(() => void st(hook).save());
    expect(st(hook).changeRow).toMatchObject({ kind: "price", was: 1200, now: 1250, yours: 1200 });
  });

  it("free stock that went while editing is asked at Save when the row no longer fits", () => {
    const { hook, live } = editForm();
    // (India Gate: 40 free + the 30 the order holds = 70 for this row; then 0 + 30 = 30)
    act(() => st(hook).setQuantity("l1", "50"));
    live(0, 1200);
    act(() => void st(hook).save());
    expect(st(hook).changeRow).toMatchObject({ kind: "stock", was: 70, now: 30, yours: 50 });
  });
});

describe("purchase orders", () => {
  function poForm() {
    const hook = renderHook(() => useSaleOrderState({ onDiscard: () => {}, kind: "purchase" }));
    hook.rerender();
    return hook;
  }
  // a product added on a row (kept on the order until it's saved)
  const draft = (sub: string, brand: string, size: number) => ({
    categoryId: "rice",
    categoryName: "rice",
    subCategoryId: sub,
    subCategoryName: sub,
    brand,
    name: null,
    packSizeCode: "KGS" as const,
    packSize: size,
    packCount: 1,
    gstPercent: 5,
  });
  function addPack(f: Form, i: number, d: ReturnType<typeof draft>) {
    act(() => s(f).startAdd(rowKey(f, i), "pack"));
    act(() => s(f).keepDraft(d));
  }

  it("a brand added on the order doesn't bring Any brand to a one-brand sub-category", () => {
    const f = poForm();
    // (row 1 ends up on the new brand's 10 kg, so Kohinoor's 5 kg is still free for Any brand)
    fill(f, 0, { sub: "basmati", brand: "kh", pack: "5|KGS|1" });
    addPack(f, 0, draft("basmati", "daawat", 10));
    act(() => s(f).setQuantity(rowKey(f, 0), "2"));
    addRow(f);
    expect(s(f).choicesFor(1).anyOpen("basmati")).toBe(false);
  });

  it("a pack size added beside an Any brand row of that size asks first; No, remove takes the row and the new product", () => {
    const f = poForm();
    fill(f, 0, { sub: "sona", brand: null, pack: K25, qty: "5" });
    addRow(f);
    act(() => s(f).pick(rowKey(f, 1), { categoryId: "rice" }));
    act(() => s(f).pick(rowKey(f, 1), { subCategoryId: "sona" }));
    addPack(f, 1, draft("sona", "tilda", 25));
    expect(s(f).askingOverlap?.rows[0]).toMatchObject({ brand: "", quantity: 5 });
    act(() => s(f).answerOverlap(false));
    expect(s(f).rows[1]!.categoryId).toBeNull();
    // (the product added there is gone: Tilda isn't offered any more)
    expect(s(f).choicesFor(1).brands("sona").map((b) => b.name)).not.toContain("Tilda");
  });

  it("the bin on an added category takes it off the row, so its + comes back", () => {
    const f = poForm();
    act(() => s(f).startAdd(rowKey(f, 0), "category"));
    act(() => s(f).addPicked({ categoryId: "new:pulses" }));
    expect(s(f).rows[0]!.categoryId).toBe("new:pulses");
    act(() => s(f).removeAdded(rowKey(f, 0), "category"));
    expect(s(f).rows[0]).toMatchObject({ categoryId: null, subCategoryId: null, groupKey: null, pack: null });
  });

  it("the bin on an added pack size clears it and what's under it; the brand stays", () => {
    const f = poForm();
    fill(f, 0, { sub: "sona", brand: "dw", pack: K10, qty: "4" });
    addPack(f, 0, draft("sona", "daawat", 50));
    expect(s(f).rows[0]!.pack).toBe("50|KGS|1");
    act(() => s(f).removeAdded(rowKey(f, 0), "pack"));
    expect(s(f).rows[0]).toMatchObject({ groupKey: "dw", pack: null, quantity: "" });
  });

  it("never asks about stock: not more than in stock, not stock changed", () => {
    const f = poForm();
    fill(f, 0, { sub: "sona", brand: "ig", pack: K25, qty: "500" });
    data.products = catalogue(0);
    f.rerender();
    act(() => s(f).next());
    expect(s(f).changeRow).toBeNull();
    expect(s(f).askingRows).toHaveLength(0);
  });

  it("a last purchase price that moved is asked only for a row with a price typed", () => {
    data.lastPrices = [{ productId: "p1", priceAfterGst: 1000 }];
    const f = poForm();
    fill(f, 0, { sub: "sona", brand: "ig", pack: K25, qty: "5" });
    // (no price typed: Current moves after Next, nothing asked)
    data.lastPrices = [{ productId: "p1", priceAfterGst: 1050 }];
    f.rerender();
    act(() => s(f).next());
    expect(s(f).changeRow).toBeNull();
    expect(s(f).currents[0]).toMatchObject({ low: 1050 });
  });

  it("...and asked when a price was typed", () => {
    data.lastPrices = [{ productId: "p1", priceAfterGst: 1000 }];
    const f = poForm();
    fill(f, 0, { sub: "sona", brand: "ig", pack: K25, qty: "5" });
    act(() => s(f).setPrice(rowKey(f, 0), "990"));
    data.lastPrices = [{ productId: "p1", priceAfterGst: 1050 }];
    f.rerender();
    act(() => s(f).next());
    expect(s(f).changeRow).toMatchObject({ kind: "price", was: 1000, now: 1050, yours: 990 });
  });
});

describe("a product made inactive while the order is filled", () => {
  // the products page switches India Gate 25 kg off
  const switchOff = (f: { rerender: () => void }) => {
    data.products = catalogue();
    data.products[0]!.packs[0]!.isActive = false;
    f.rerender();
  };

  it("Next asks about it first, with the row as it read; nothing else of that row is asked", () => {
    const f = form();
    fill(f, 0, { sub: "sona", brand: "ig", pack: K25, qty: "30" });
    act(() => s(f).setPrice(rowKey(f, 0), "1150"));
    switchOff(f);
    act(() => s(f).next());
    expect(s(f).changeRow).toMatchObject({ kind: "inactive", names: { brand: "India Gate", pack: "25 kg" } });
    act(() => s(f).answerChange(true));
    expect(s(f).changeRow).toBeNull();
  });

  it("Remove takes the row off and the next question comes", () => {
    const f = form();
    fill(f, 0, { sub: "sona", brand: "ig", pack: K25, qty: "30" });
    addRow(f);
    fill(f, 1, { sub: "sona", brand: "dw", pack: K10, qty: "4" });
    act(() => s(f).setPrice(rowKey(f, 1), "480"));
    data.products = catalogue();
    data.products[0]!.packs[0]!.isActive = false;
    data.products[1]!.packs[1]!.priceAfterGst = 520;
    f.rerender();
    act(() => s(f).next());
    expect(s(f).changeRow?.kind).toBe("inactive");
    act(() => s(f).removeInactive());
    expect(s(f).rows).toHaveLength(1);
    expect(s(f).changeRow).toMatchObject({ kind: "price", was: 500, now: 520 });
  });

  it("Go back opens that row alone", () => {
    const f = form();
    fill(f, 0, { sub: "sona", brand: "ig", pack: K25, qty: "30" });
    addRow(f);
    fill(f, 1, { sub: "sona", brand: "dw", pack: K10, qty: "4" });
    switchOff(f);
    act(() => s(f).next());
    act(() => s(f).answerChange(false));
    expect(s(f).isOpen(rowKey(f, 0))).toBe(true);
    expect(s(f).isOpen(rowKey(f, 1))).toBe(false);
  });

  it("a purchase order asks too", () => {
    const f = renderHook(() => useSaleOrderState({ onDiscard: () => {}, kind: "purchase" }));
    f.rerender();
    fill(f, 0, { sub: "sona", brand: "ig", pack: K25, qty: "30" });
    switchOff(f);
    act(() => s(f).next());
    expect(s(f).changeRow?.kind).toBe("inactive");
  });
});
