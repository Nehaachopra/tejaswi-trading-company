"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { packLabel } from "~/lib/format";
import { cn } from "~/lib/utils";

import { type GodownProduct, ProductFace } from "../../godowns/product-face";
import { productTitle } from "../../../product/products/product-tile";
import { CountBox } from "./count-box";

// a product on the counting list, as the Stock page's godown card shows it: its pack sizes on one line, then the image
// and name (no quantity: the count is blind); the Counted row in Move's place counts the picked pack size. A submitted
// godown's card shows what was counted, plain
export function CountPackCard({
  group,
  lineOf,
  values,
  onChange,
  readOnly,
  attempt,
}: {
  group: GodownProduct;
  // each pack size's count line
  lineOf: Map<string, string>;
  // what's typed, by count line
  values: Record<string, string>;
  onChange: (lineId: string, value: string) => void;
  readOnly: boolean;
  // how many times Submit was tapped: each time, the first pack size left empty is picked
  attempt: number;
}) {
  const t = useTranslations("stock.count.take");
  const valueOf = (productId: string) => values[lineOf.get(productId) ?? ""] ?? "";
  const [selected, setSelected] = useState(group.packs[0]!.productId);
  const pack = group.packs.find((p) => p.productId === selected) ?? group.packs[0]!;
  const lineId = lineOf.get(pack.productId) ?? "";
  const value = valueOf(pack.productId);

  // Submit tapped with some left empty: show the first one here
  useEffect(() => {
    if (attempt === 0) return;
    const empty = group.packs.find((p) => valueOf(p.productId) === "");
    if (empty) setSelected(empty.productId);
    // (only on a new tap of Submit)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  const anyEmpty = attempt > 0 && group.packs.some((p) => valueOf(p.productId) === "");
  const label = `${productTitle(group)} ${packLabel(pack.packSize, pack.packSizeCode, pack.packCount)}`;

  return (
    <li className={cn("flex min-w-0 flex-col gap-2.5 rounded-control border p-2.5", anyEmpty ? "border-danger" : "border-chestnut/20")}>
      <ProductFace group={group} packs={group.packs} pack={pack} onSelect={setSelected} showQuantity={false} />

      {/* Counted for the picked pack size, where the Stock page has Move */}
      <div className="flex items-center justify-between gap-3">
        <span className={cn("text-sm", attempt > 0 && value === "" && !readOnly ? "font-semibold text-danger" : "text-chestnut/70")}>
          {t("counted")}
        </span>
        {readOnly ? (
          <span className="tabular font-heading text-2xl font-bold leading-8">{value === "" ? "–" : Number(value).toLocaleString("en-IN")}</span>
        ) : (
          <CountBox
            value={value}
            onChange={(v) => onChange(lineId, v)}
            label={t("countedOf", { product: label })}
            lessLabel={t("less", { product: label })}
            moreLabel={t("more", { product: label })}
            invalid={attempt > 0 && value === ""}
          />
        )}
      </div>
    </li>
  );
}

// count lines as the Stock page's product cards: one card per sub-category, brand, name and unit, its pack sizes in order
export function groupLines<
  L extends {
    id: string;
    productId: string;
    subCategoryId: string | null;
    brand: string | null;
    name: string | null;
    categoryName: string | null;
    subCategoryName: string | null;
    packSize: number | null;
    packSizeCode: "KGS" | "LTR" | "BOX" | "PCS" | null;
    packCount: number | null;
    imageUrl: string | null;
  },
>(lines: L[]) {
  const groups: GodownProduct[] = [];
  const lineOf = new Map<string, string>();
  for (const l of lines) {
    lineOf.set(l.productId, l.id);
    const key = `${l.subCategoryId}|${l.brand}|${l.name ?? ""}|${l.packSizeCode}`;
    let g = groups.find((x) => x.key === key);
    if (!g) {
      g = {
        key,
        categoryName: l.categoryName ?? "",
        subCategoryName: l.subCategoryName ?? "",
        brand: l.brand ?? "",
        name: l.name,
        imageUrl: l.imageUrl,
        packs: [],
      };
      groups.push(g);
    }
    g.imageUrl ??= l.imageUrl;
    g.packs.push({ productId: l.productId, packSize: l.packSize ?? 0, packSizeCode: l.packSizeCode ?? "PCS", packCount: l.packCount ?? 1, quantity: 0, imageUrl: l.imageUrl });
  }
  return { groups, lineOf };
}
