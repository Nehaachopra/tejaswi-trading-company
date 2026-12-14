import { isNewName, newName } from "~/providers/categories";
import { asField, packPriceFromRate, parseAmount, rateFromPackPrice } from "~/lib/price";

export const CODES = ["KGS", "LTR", "BOX", "PCS"] as const;
export type Code = (typeof CODES)[number];

// a pack size being typed; the rate (per unit, before GST) and the price (GST included) fill each other in,
// and `from` remembers which was typed last, so a new size or GST % recalculates the other one
export type PackDraft = {
  key: number;
  packSizeCode: Code;
  packSize: string;
  // how many of that size make one pack (1 ltr × 10); "1" to start
  packCount: string;
  gstPercent: string;
  rate: string;
  priceAfterGst: string;
  from: "rate" | "price";
};

export const emptyPack = (key: number, packSizeCode: Code = "KGS"): PackDraft => ({
  key,
  packSizeCode,
  packSize: "",
  packCount: "1",
  gstPercent: "",
  rate: "",
  priceAfterGst: "",
  from: "price",
});

// numbers as typed: a pack size is a whole number above 0; GST 0–100; a price 0 or more, up to paise
export const wholeAbove0 = (v: string) => /^\d+$/.test(v.trim()) && Number(v) > 0;
export const percent = (v: string) => /^\d+(\.\d{1,2})?$/.test(v.trim()) && Number(v) <= 100;
export const money = (v: string) => /^\d+(\.\d{1,2})?$/.test(v.trim());

// after any change, work out whichever of rate and price wasn't typed last
export function settle(p: PackDraft): PackDraft {
  // the units in one pack: its size × the count
  const size = wholeAbove0(p.packSize) && wholeAbove0(p.packCount) ? Number(p.packSize) * Number(p.packCount) : null;
  const gst = parseAmount(p.gstPercent);
  if (size == null || gst == null || gst > 100) return p;
  if (p.from === "rate") {
    const rate = parseAmount(p.rate);
    return rate == null ? p : { ...p, priceAfterGst: asField(packPriceFromRate(rate, size, gst)) };
  }
  const price = parseAmount(p.priceAfterGst);
  return price == null ? p : { ...p, rate: asField(rateFromPackPrice(price, size, gst)) };
}

export const packKey = (code: string, size: string | number, count: string | number = 1) => `${code}:${Number(size)}:${Number(count)}`;

// what's wrong with one pack size
export const packProblems = (p: PackDraft) => ({
  size: !wholeAbove0(p.packSize) || !wholeAbove0(p.packCount),
  gst: !percent(p.gstPercent),
  price: !money(p.priceAfterGst),
});
export const packOk = (p: PackDraft) => !Object.values(packProblems(p)).some(Boolean);

// as the API takes them
export const packInput = (packs: PackDraft[]) =>
  packs.map((p) => ({
    packSizeCode: p.packSizeCode,
    packSize: Number(p.packSize),
    packCount: Number(p.packCount),
    gstPercent: Number(p.gstPercent),
    priceAfterGst: Number(p.priceAfterGst),
  }));

// the units (kg, ltr ...) a category's products are already sold in, every pack size's, across all its sub-categories:
// one locks a new product's unit to it; more than one (older products) offers only those; none (a new or empty
// category) offers every unit
export function categoryUnits(products: { categoryId: string; packs: { packSizeCode: string }[] }[], categoryId: string | null) {
  if (!categoryId) return [];
  const found = new Set(products.filter((g) => g.categoryId === categoryId).flatMap((g) => g.packs.map((p) => p.packSizeCode)));
  return CODES.filter((c) => found.has(c));
}

// the same for a category that may be only a name yet (`new:<name>`): an inactive one's of that name too
export function unitsOf(products: { categoryId: string; categoryName: string; packs: { packSizeCode: string }[] }[], categoryId: string | null) {
  const name = categoryId && isNewName(categoryId) ? newName(categoryId).toLowerCase() : null;
  return categoryUnits(name === null ? products : products.map((g) => (g.categoryName.toLowerCase() === name ? { ...g, categoryId: categoryId! } : g)), categoryId);
}
