type Code = "KGS" | "LTR" | "BOX" | "PCS";

// the pack size an open line names, as a key: the sub-category and the whole pack size
const openKey = (subCategory: string, size: number, code: Code, count: number) => `${subCategory}|${size}|${code}|${count}`;

// an order's lines, each with how many have gone out (or come in) on it, from what its standing sales (or purchases)
// carried: a named product's line counts every one of that product; an open line (no brand) counts what was carried of
// any product of its sub-category and pack size beyond what a named line of that product took. Sale and purchase
// orders both count this way
export type ProgressLine = {
  id: string;
  productId: string | null;
  subCategoryId: string | null;
  subCategoryName: string | null;
  packSize: number | null;
  packSizeCode: Code | null;
  packCount: number | null;
  quantity: number;
};
export type Carried = {
  productId: string;
  quantity: number;
  subCategoryId: string | null;
  subCategoryName: string | null;
  packSize: number;
  packCount: number;
  packSizeCode: Code;
};
export function progressOf<L extends ProgressLine>(lines: L[], sold: Carried[]) {
  // each product's total, then what's left of it after its own named line
  const byProduct = new Map<string, (typeof sold)[number] & { quantity: number }>();
  for (const s of sold) {
    const had = byProduct.get(s.productId);
    byProduct.set(s.productId, { ...s, quantity: (had?.quantity ?? 0) + s.quantity });
  }
  const named = new Map(lines.filter((l) => l.productId).map((l) => [l.productId!, l.quantity]));
  const leftById = new Map<string, number>();
  const leftByName = new Map<string, number>();
  for (const p of byProduct.values()) {
    const left = Math.max(0, p.quantity - (named.get(p.productId) ?? 0));
    if (left === 0) continue;
    if (p.subCategoryId) {
      const k = openKey(p.subCategoryId, p.packSize, p.packSizeCode, p.packCount);
      leftById.set(k, (leftById.get(k) ?? 0) + left);
    } else if (p.subCategoryName) {
      const k = openKey(p.subCategoryName, p.packSize, p.packSizeCode, p.packCount);
      leftByName.set(k, (leftByName.get(k) ?? 0) + left);
    }
  }

  return lines.map((l) => {
    if (l.productId) return { ...l, went: byProduct.get(l.productId)?.quantity ?? 0 };
    const went =
      (leftById.get(openKey(l.subCategoryId!, l.packSize!, l.packSizeCode!, l.packCount!)) ?? 0) +
      (leftByName.get(openKey(l.subCategoryName!, l.packSize!, l.packSizeCode!, l.packCount!)) ?? 0);
    return { ...l, went };
  });
}
