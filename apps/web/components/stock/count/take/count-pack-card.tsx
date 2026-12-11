"use client";

import { Box, Pencil, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";

import { packLabel } from "~/lib/format";
import { ICON_BUTTON } from "~/components/ui/page-styles";
import { cn } from "~/lib/utils";

import { GODOWN_TAG } from "../../godowns/godown-shell";
import type { GodownProduct } from "../../godowns/product-face";
import { productTitle, TileTop } from "../../../product/products/product-tile";
import { CountPopup } from "./count-popup";

// a product on the counting list, a copy of its card on /stock/<godown>: pack sizes on top, the name and category |
// sub-category, the photo, then the picked pack size's count with a pencil beside it, or Add count till counted (where
// that card has the quantity and Move; no app quantity: blind); either opens the count popup
export function CountPackCard({
  group,
  values,
  onChange,
  attempt,
  added,
  onRemove,
  place,
}: {
  group: GodownProduct;
  // where it's being counted (Godown / Office and its name), for the count popup
  place: string;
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
  // the count popup, open for the picked pack size
  const [open, setOpen] = useState(false);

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
        "on-ivory flex min-w-0 flex-col gap-2 rounded-control border p-2.5 bg-ivory text-chestnut",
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

      {/* what was counted of the picked pack size (no app quantity: the count is blind), or Add count */}
      <CountEntry
        value={value}
        editLabel={t("editCount", { product: label })}
        addText={t("addCount")}
        invalid={attempt > 0 && value === ""}
        onOpen={() => setOpen(true)}
      />

      {/* the count popup for the picked pack size */}
      {open && (
        <CountPopup
          group={group}
          pack={pack}
          value={value}
          place={place}
          onSave={(v) => onChange(pack.productId, v)}
          onClose={() => setOpen(false)}
        />
      )}
    </li>
  );
}

// a button on the photo's top-right corner, as the Products card's Details
const PHOTO_BUTTON =
  "absolute right-1.5 top-1.5 grid size-[34px] place-items-center rounded-control bg-ivory text-chestnut shadow-[0_1px_2px_rgba(60,25,10,0.08),0_3px_10px_rgba(60,25,10,0.1)] hover:bg-chestnut/8";

// one pack size's count under the photo: once counted, the number with a pencil beside it; not yet, Add count. Either
// opens the count popup
function CountEntry({
  value,
  editLabel,
  addText,
  invalid,
  onOpen,
}: {
  value: string;
  editLabel: string;
  addText: string;
  invalid: boolean;
  onOpen: () => void;
}) {
  if (value !== "") {
    return (
      <div className="mt-auto flex items-center justify-center gap-2">
        {/* the count behind a box, as /stock/<godown>'s quantity */}
        <span className="flex flex-1 items-center justify-start gap-1.5 truncate rounded-lg tabular font-heading text-xl font-bold text-chestnut p-1">
          <Box className="size-3.5" aria-hidden />
          {Number(value).toLocaleString("en-IN")}
        </span>
        {/* the pencil beside it, where that card has Move */}
        <button
          type="button"
          aria-label={editLabel}
          title={editLabel}
          onClick={onOpen}
          className={`${ICON_BUTTON} p-2`}
        >
          <Pencil className="size-4" aria-hidden />
        </button>
      </div>
    );
  }
  return (
    // Add count: an outline button across the card, red once Submit was tapped with this one empty
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "mt-auto flex min-h-10 w-full items-center justify-center rounded-control border px-4 text-sm font-semibold transition-colors hover:bg-chestnut/[0.06]",
        invalid ? "border-danger text-danger" : "border-chestnut",
      )}
    >
      {addText}
    </button>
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
