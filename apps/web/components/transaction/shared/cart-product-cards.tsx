"use client";

import { Lock, Pencil, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { ICON_BUTTON } from "~/components/ui/page-styles";
import { packLabel, rupees } from "~/lib/format";

import {
  type Pack,
  type ProductGroup,
  productTitle,
  TileTop,
} from "../../product/products/product-tile";

// one pack size in the cart: its cart row's id (what the pen and bin act on), the pack, its rate and how many
export type CartPack = { rowId: string; pack: Pack; rate: number; quantity: number };

// a sale's or purchase's cart: a card for each pack size in it, in the order they went in: its pack size on top, the
// name and photo; then its rate and quantity, and under them the bin and the pen.
// `rows`: in the order they went in; `kept`: one that can't come out (a return's replaced item), no bin
// a row under the photo: its name on the left, its figure on the right
export type DetailRow = { key: string; label: string; value: ReactNode };
export function CartProductCards({
  rows,
  onOpen,
  onRemove,
  kept,
  lockedReason,
  detailRows,
}: {
  // the rows under the photo in place of the rate and quantity (a sale return's: the rate, how many with the old
  // quantity struck off, and Replace or Refund)
  detailRows?: (rowId: string) => DetailRow[];
  rows: (CartPack & { group: ProductGroup })[];
  onOpen: (rowId: string) => void;
  onRemove: (rowId: string) => void;
  kept: (productId: string) => boolean;
  // an edit's item that can't change (refunded, or its replacement still to come): a lock in place of the pen, its tap
  // saying why
  lockedReason?: (productId: string) => string | null;
}) {
  return (
    <ul className="-mx-1 grid grid-cols-2 content-start gap-2 px-1 py-0.5 sm:gap-3">
      {rows.map(({ group, ...r }) => (
        <CartCard
          key={r.rowId}
          group={group}
          packs={[r]}
          onOpen={onOpen}
          onRemove={onRemove}
          kept={kept}
          lockedReason={lockedReason}
          detailRows={detailRows}
        />
      ))}
    </ul>
  );
}

function CartCard({
  group,
  packs,
  onOpen,
  onRemove,
  kept,
  lockedReason,
  detailRows,
}: {
  detailRows?: (rowId: string) => DetailRow[];
  group: ProductGroup;
  packs: CartPack[];
  onOpen: (rowId: string) => void;
  onRemove: (rowId: string) => void;
  kept: (productId: string) => boolean;
  // an edit's item that can't change (refunded, or its replacement still to come): a lock in place of the pen, its tap
  // saying why
  lockedReason?: (productId: string) => string | null;
}) {
  const t = useTranslations("transactions.sale");
  const [picked, setPicked] = useState(packs[0]!.pack.productId);
  // (the one picked taken out: the first that's left)
  const line = packs.find((p) => p.pack.productId === picked) ?? packs[0]!;
  const { pack } = line;
  const reason = lockedReason?.(pack.productId) ?? null;
  // a locked one's reason, shown under it once its lock is tapped
  const [saying, setSaying] = useState(false);
  const label = `${productTitle(group)} ${packLabel(pack.packSize, pack.packSizeCode, pack.packCount)}`;
  const row = (name: string, value: ReactNode, key?: string) => (
    <p key={key} className="flex items-baseline justify-between gap-2 text-xs">
      <span>{name}</span>
      <b className="truncate text-sm font-bold">{value}</b>
    </p>
  );
  return (
    // (only its buttons do something; a tap on the card doesn't)
    <li className="row-arrive flex min-w-0 flex-col gap-2 rounded-control border border-chestnut/15 p-2.5 sm:p-3.5">
      <TileTop
        group={{ ...group, packs: packs.map((p) => p.pack) }}
        pack={pack}
        onPack={setPicked}
      />
      {/* the rate and how many, under a line */}
      <div className="tabular mt-auto flex flex-col gap-1 border-t border-chestnut/15 pt-2">
        {detailRows ? (
          detailRows(line.rowId).map((r) => row(r.label, r.value, r.key))
        ) : (
          <>
            {row(t("rate"), rupees(line.rate))}
            {row(t("quantity"), line.quantity.toLocaleString("en-IN"))}
          </>
        )}
      </div>
      {/* under a line, the bin (not for a return's replaced item, which can't come out), then the pen */}
      <div className="flex items-center justify-end border-t border-chestnut/15 gap-1">
        {!kept(pack.productId) && (
          <button
            type="button"
            aria-label={`${t("remove")}: ${label}`}
            title={t("remove")}
            onClick={() => onRemove(line.rowId)}
            className={`${ICON_BUTTON} size-10 text-danger`}
          >
            <Trash2 className="size-4" aria-hidden />
          </button>
        )}
        {reason ? (
          <button
            type="button"
            aria-label={`${label}: ${reason}`}
            title={reason}
            onClick={() => setSaying((on) => !on)}
            className={`${ICON_BUTTON} size-10 text-chestnut/60`}
          >
            <Lock className="size-4" aria-hidden />
          </button>
        ) : (
          <button
            type="button"
            aria-haspopup="dialog"
            aria-label={`${t("change")}: ${label}`}
            title={t("change")}
            onClick={() => onOpen(line.rowId)}
            className={`${ICON_BUTTON} size-10`}
          >
            <Pencil className="size-4" aria-hidden />
          </button>
        )}
      </div>
      {reason && saying && <p className="text-xs text-chestnut/70">{reason}</p>}
    </li>
  );
}
