"use client";

import { Box, Pencil, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { packLabel, titleCase } from "~/lib/format";
import { ICON_BUTTON } from "~/components/ui/page-styles";
import { cn } from "~/lib/utils";

import { GODOWN_TAG } from "../../godowns/godown-shell";
import type { GodownProduct } from "../../godowns/product-face";
import { PackChips } from "../../../product/products/pack-chips";
import { ProductImage, productTitle } from "../../../product/products/product-tile";
import { QuantityBox } from "../../../transaction/shared/pack-parts";
import { COUNT_MAX } from "./count-max";

// a product on the counting list, laid out as the same godown's card on the day page: its pack sizes on one line, the
// name and category | sub-category, the photo, then the box counting the picked pack size (no app quantity: blind)
export function CountPackCard({
  group,
  values,
  onChange,
  attempt,
  added,
  onRemove,
}: {
  group: GodownProduct;
  // pack sizes added while counting (they can be taken off the list), and taking one off
  added: Set<string>;
  onRemove: (productId: string, label: string) => void;
  // what's typed, by pack size
  values: Record<string, string>;
  onChange: (productId: string, value: string) => void;
  // how many times Submit was tapped: each time, the first pack size left empty is picked
  attempt: number;
}) {
  const t = useTranslations("stock.count.take");
  const tg = useTranslations("stock.godowns");
  const valueOf = (productId: string) => values[productId] ?? "";
  const [selected, setSelected] = useState(group.packs[0]!.productId);
  const pack = group.packs.find((p) => p.productId === selected) ?? group.packs[0]!;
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
  const kind = [group.categoryName, group.subCategoryName]
    .filter(Boolean)
    .map(titleCase)
    .join(" | ");
  const label = `${productTitle(group)} ${packLabel(pack.packSize, pack.packSizeCode, pack.packCount)}`;

  return (
    <li
      className={cn(
        "flex min-w-0 flex-col gap-2 rounded-control border p-2.5",
        anyEmpty ? "border-danger" : "border-chestnut/15",
      )}
    >
      {/* added here by + Product: says so, with the bin to take it off the list again */}
      {added.has(pack.productId) && (
        <div className="flex items-center justify-between gap-2">
          <span className={GODOWN_TAG}>{t("added")}</span>
          <button
            type="button"
            aria-label={t("remove", { product: label })}
            onClick={() => onRemove(pack.productId, label)}
            className={`${ICON_BUTTON} size-9`}
          >
            <Trash2 className="size-4" aria-hidden />
          </button>
        </div>
      )}

      {/* the pack sizes, as the day page's card has its one */}
      <PackChips
        packs={group.packs.map((p) => ({ ...p, isActive: true }))}
        selected={pack.productId}
        onSelect={setSelected}
        label={tg("packSizes")}
      />

      {/* the name, then category | sub-category */}
      <div className="min-w-0">
        <p
          className="truncate font-heading text-base font-bold leading-6"
          title={productTitle(group)}
        >
          {productTitle(group)}
        </p>
        <p className="truncate text-xs opacity-70" title={kind}>
          {kind}
        </p>
      </div>

      {/* the photo, one height at every width */}
      <ProductImage
        group={group}
        imageUrl={pack.imageUrl}
        className="h-24 w-full aspect-auto! grid-rows-[100%]"
      />

      {/* what was counted of the picked pack size (no app quantity: the count is blind) */}
      <CountEntry
        key={pack.productId}
        value={value}
        onChange={(v) => onChange(pack.productId, v)}
        label={t("countedOf", { product: label })}
        editLabel={t("editCount", { product: label })}
        doneLabel={t("doneCount", { product: label })}
        saveText={t("save")}
        invalid={attempt > 0 && value === ""}
      />
    </li>
  );
}

// one pack size's count: the − / + box while empty or being typed in; once typing is done, the number with a pen on
// the right, which opens the box again (the pen gone while it's open); Save under the box closes it
function CountEntry({
  value,
  onChange,
  label,
  editLabel,
  doneLabel,
  saveText,
  invalid,
}: {
  doneLabel: string;
  saveText: string;
  value: string;
  onChange: (v: string) => void;
  label: string;
  editLabel: string;
  invalid: boolean;
}) {
  const [editing, setEditing] = useState(false);
  // a tap inside (− or +) keeps the box open, even where buttons take no focus
  const pressing = useRef(false);

  if (!editing && value !== "") {
    return (
      <div className="mt-auto flex min-h-11 items-center justify-between gap-2">
        {/* a box before the count, as on the Stock page's product cards */}
        <span className="flex items-center gap-1.5 tabular font-heading text-lg font-bold">
          <Box className="size-3.5" aria-hidden />
          {Number(value).toLocaleString("en-IN")}
        </span>
        <button
          type="button"
          aria-label={editLabel}
          onClick={() => setEditing(true)}
          className={`${ICON_BUTTON} size-11`}
        >
          <Pencil className="size-4" aria-hidden />
        </button>
      </div>
    );
  }
  return (
    <div
      className="mt-auto flex flex-col gap-2"
      onFocus={() => setEditing(true)}
      onPointerDown={() => {
        pressing.current = true;
        setEditing(true);
      }}
      onPointerUp={() => setTimeout(() => (pressing.current = false), 0)}
      onBlur={(e) => {
        if (pressing.current || e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setEditing(false);
      }}
    >
      <QuantityBox
        value={value}
        onChange={onChange}
        min={0}
        max={COUNT_MAX}
        maxDigits={7}
        keepZero
        autoFocus={editing}
        label={label}
        invalid={invalid}
      />
      {/* Save, under the box, an outline button: done typing (once there's a number) */}
      {value !== "" && (
        <button
          type="button"
          aria-label={doneLabel}
          onClick={() => setEditing(false)}
          className="flex min-h-10 w-full items-center justify-center rounded-control border border-chestnut/50 px-4 text-sm font-semibold hover:border-chestnut"
        >
          {saveText}
        </button>
      )}
    </div>
  );
}

// count lines as the Stock page's product cards: one card per sub-category, brand, name and unit, its pack sizes in order
export function groupLines<
  L extends {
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
  for (const l of lines) {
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
    g.packs.push({
      productId: l.productId,
      packSize: l.packSize ?? 0,
      packSizeCode: l.packSizeCode ?? "PCS",
      packCount: l.packCount ?? 1,
      quantity: 0,
      imageUrl: l.imageUrl,
    });
  }
  return groups;
}
