"use client";

import { Box, Pencil, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";

import { packLabel } from "~/lib/format";
import { ICON_BUTTON } from "~/components/ui/page-styles";
import { cn } from "~/lib/utils";

import { GODOWN_TAG } from "../../godowns/godown-shell";
import type { GodownProduct } from "../../godowns/product-face";
import { productTitle, TileTop } from "../../../product/products/product-tile";
import { QuantityBox } from "../../../transaction/shared/pack-parts";
import { COUNT_MAX } from "./count-max";

// a product on the counting list, a copy of its card on /stock/<godown>: pack sizes on top, the name and category |
// sub-category, the photo, then the picked pack size's count (the − / + box till typed, then the chestnut pill with a
// pencil beside it, where that card has the quantity and Move; no app quantity: blind)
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
  // every pack size being counted is in use, so no chip is dashed
  const shown = useMemo(() => ({ ...group, packs: group.packs.map((p) => ({ ...p, isActive: true })) }), [group]);
  const label = `${productTitle(group)} ${packLabel(pack.packSize, pack.packSizeCode, pack.packCount)}`;

  return (
    <li
      className={cn(
        "on-ivory flex min-w-0 flex-col gap-2 rounded-control border p-2.5",
        anyEmpty ? "border-danger" : "border-chestnut/20",
      )}
    >
      {/* the top half as /stock/<godown>'s card: pack sizes, the name and category | sub-category, the photo; added here
          by + Product: Added on the photo's left corner, the bin to take it off the list on its right */}
      <TileTop
        group={shown}
        pack={shown.packs.find((p) => p.productId === pack.productId) ?? shown.packs[0]!}
        onPack={setSelected}
        photoButton={
          added.has(pack.productId) && (
            <>
              <span className={`${GODOWN_TAG} absolute left-1.5 top-1.5 bg-ivory`}>{t("added")}</span>
              <button
                type="button"
                aria-label={t("remove", { product: label })}
                onClick={() => onRemove(pack.productId, label)}
                className={PHOTO_BUTTON}
              >
                <Trash2 className="size-4" aria-hidden />
              </button>
            </>
          )
        }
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

// a button on the photo's top-right corner, as the Products card's Details
const PHOTO_BUTTON =
  "absolute right-1.5 top-1.5 grid size-[34px] place-items-center rounded-control bg-ivory text-chestnut shadow-[0_1px_2px_rgba(60,25,10,0.08),0_3px_10px_rgba(60,25,10,0.1)] hover:bg-chestnut/8";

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
      <div className="mt-auto flex items-center justify-center">
        {/* the count on a chestnut pill behind a box, as /stock/<godown>'s quantity */}
        <span className="flex flex-1 items-center justify-center gap-1.5 truncate rounded-lg bg-chestnut py-1 tabular font-heading text-xl font-semibold text-ivory">
          <Box className="size-3.5" aria-hidden />
          {Number(value).toLocaleString("en-IN")}
        </span>
        {/* the pencil beside it, where that card has Move */}
        <button
          type="button"
          aria-label={editLabel}
          title={editLabel}
          onClick={() => setEditing(true)}
          className={`${ICON_BUTTON} p-2`}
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
