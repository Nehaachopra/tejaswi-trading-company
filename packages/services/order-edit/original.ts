import { randomUUID } from "node:crypto";
import { db, eq, sql } from "@repo/database";
import { categoriesTable, deletedProductsTable, productsTable, subCategoriesTable } from "@repo/database/schema";

import { anyProduct } from "../product/any-product";
import type { OrderEditModel } from "./model";

const UNIT = { KGS: "kg", LTR: "ltr", BOX: "box", PCS: "pcs" } as const;

// what every order's line has (a sale order's and a purchase order's), for its edits to be undone
type BaseLine = {
  id: string;
  productId: string | null;
  subCategoryId: string | null;
  category: string;
  subCategory: string;
  title: string;
  packSize: number;
  packCount: number;
  packSizeCode: keyof typeof UNIT;
  quantity: number;
  rateBeforeGst: number | null;
};

// an order as first placed: today's lines, expected day and remarks with its edits undone, newest first (an item added
// taken off, one removed put back, each quantity, rate, expected day and remarks as it was before). A removed product
// is named as it is now (listed or deleted); a removed row of any brand from the name its edit kept. `bare`: the rest
// of a line put back (its figures; the document shows only names and quantities)
export async function undoEdits<L extends BaseLine>(
  now: { lines: L[]; expectedDeliveryDate: string | null; remarks: string | null; edits: OrderEditModel[] },
  bare: Omit<L, keyof BaseLine>,
) {
  type Line = L;
  const openName = (l: Pick<Line, "title" | "packSize" | "packSizeCode" | "packCount">) =>
    `${l.title} ${l.packSize} ${UNIT[l.packSizeCode]}${l.packCount > 1 ? ` × ${l.packCount}` : ""}`.trim();
  const keyOf = (l: Line) => l.productId ?? `name:${openName(l).toLowerCase()}`;
  const changeKey = (c: { productId: string | null; itemName: string | null }) => c.productId ?? `name:${(c.itemName ?? "").toLowerCase()}`;
  const productLine = async (productId: string, quantity: number, rate: number | null): Promise<Line | null> => {
    const [p] = await db
      .select({
        brand: anyProduct.brand,
        name: anyProduct.name,
        packSize: anyProduct.packSize,
        packCount: anyProduct.packCount,
        packSizeCode: anyProduct.packSizeCode,
        category: anyProduct.categoryName,
        subCategory: sql<string | null>`coalesce((select s.name from ${subCategoriesTable} s where s.id = ${productsTable.subCategoryId}), ${deletedProductsTable.subCategoryName})`,
      })
      .from(sql`(select ${productId}::uuid as id) as wanted`)
      .leftJoin(productsTable, sql`${productsTable.id} = wanted.id`)
      .leftJoin(deletedProductsTable, sql`${deletedProductsTable.id} = wanted.id`)
      .leftJoin(categoriesTable, eq(categoriesTable.id, productsTable.categoryId));
    if (!p?.brand) return null;
    return {
      ...bare,
      id: randomUUID(),
      productId,
      subCategoryId: null,
      category: p.category ?? "",
      subCategory: p.subCategory ?? "",
      title: [p.brand, p.name].filter(Boolean).join(" "),
      packSize: p.packSize,
      packCount: p.packCount,
      packSizeCode: p.packSizeCode,
      quantity,
      rateBeforeGst: rate,
    } as Line;
  };
  // a row of any brand put back, from its kept name ("Sona masoori 25 kg × 2"): its sub-category (and that one's
  // category, when it's still listed) and pack size
  const openLine = async (itemName: string, quantity: number, rate: number | null): Promise<Line | null> => {
    const m = /^(.*) (\d+(?:\.\d+)?) (kg|ltr|box|pcs)(?: × (\d+))?$/.exec(itemName);
    if (!m) return null;
    const code = (Object.keys(UNIT) as (keyof typeof UNIT)[]).find((k) => UNIT[k] === m[3])!;
    const [sub] = await db
      .select({ id: subCategoriesTable.id, category: categoriesTable.name })
      .from(subCategoriesTable)
      .innerJoin(categoriesTable, eq(categoriesTable.id, subCategoriesTable.categoryId))
      .where(sql`lower(${subCategoriesTable.name}) = lower(${m[1]!})`);
    return {
      ...bare,
      id: randomUUID(),
      productId: null,
      subCategoryId: sub?.id ?? null,
      category: sub?.category ?? "",
      subCategory: m[1]!,
      title: m[1]!,
      packSize: Number(m[2]),
      packCount: Number(m[4] ?? 1),
      packSizeCode: code,
      quantity,
      rateBeforeGst: rate,
    } as Line;
  };

  let lines: Line[] = now.lines.map((l) => ({ ...l }));
  let expected = now.expectedDeliveryDate;
  let remarks = now.remarks;
  for (const e of [...now.edits].reverse()) {
    for (const c of e.changes) {
      const at = lines.findIndex((l) => keyOf(l) === changeKey(c));
      const num = (v: string | null) => (v === null ? null : Number(v));
      if (c.field === "item_added") lines = lines.filter((_, i) => i !== at);
      else if (c.field === "item_removed" && at === -1) {
        const rate = num(e.changes.find((x) => x.field === "rate" && changeKey(x) === changeKey(c))?.from ?? null);
        const back = c.productId ? await productLine(c.productId, Number(c.from ?? 0), rate) : await openLine(c.itemName ?? "", Number(c.from ?? 0), rate);
        if (back) lines.push(back);
      } else if (c.field === "quantity" && at !== -1) lines[at] = { ...lines[at]!, quantity: Number(c.from ?? 0) };
      else if (c.field === "rate" && at !== -1) lines[at] = { ...lines[at]!, rateBeforeGst: num(c.from) };
      else if (c.field === "expected_delivery") expected = c.from;
      else if (c.field === "remarks") remarks = c.from;
    }
  }
  return { lines, expectedDeliveryDate: expected, remarks };
}
