"use client";

import { Pencil, Trash2 } from "lucide-react";
import { useState } from "react";

import { ICON_BUTTON } from "~/components/ui/page-styles";
import { packLabel, rupees } from "~/lib/format";

import {
  type Pack,
  type ProductGroup,
  productTitle,
  TileTop,
} from "../../product/products/product-tile";
import { useSaleEntry } from "./state";

// one pack size of a product in the cart: its cart row, with what the card shows of it
type CartPack = { rowId: string; pack: Pack; rate: number; quantity: number };

// the sale's cart as the products stage shows its products: a card each, its pack sizes in the cart on top, the name and
// photo; then, for the pack size picked, its rate and quantity, and under them the bin and the pen
export function SaleCartCards() {
  const { cartRows, packOf, productOf } = useSaleEntry();
  // the products in the order they went in, each with its pack sizes smallest first
  const cards = new Map<string, { group: ProductGroup; packs: CartPack[] }>();
  for (const r of cartRows) {
    const found = packOf(productOf(r.id));
    if (!found) continue;
    const card = cards.get(found.group.key) ?? { group: found.group, packs: [] };
    card.packs.push({
      rowId: r.id,
      pack: found.pack,
      rate: r.rate / 100,
      quantity: Number(r.quantity) || 0,
    });
    cards.set(found.group.key, card);
  }
  return (
    <ul className="-mx-1 grid grid-cols-2 content-start gap-2 px-1 py-0.5 sm:gap-3">
      {[...cards.values()].map((c) => (
        <CartCard
          key={c.group.key}
          group={c.group}
          packs={c.packs.sort(
            (a, b) =>
              a.pack.packSize * a.pack.packCount - b.pack.packSize * b.pack.packCount,
          )}
        />
      ))}
    </ul>
  );
}

function CartCard({ group, packs }: { group: ProductGroup; packs: CartPack[] }) {
  const { t, setCardFor, removeLine, kept } = useSaleEntry();
  const [picked, setPicked] = useState(packs[0]!.pack.productId);
  // (the one picked taken out: the first that's left)
  const line = packs.find((p) => p.pack.productId === picked) ?? packs[0]!;
  const { pack } = line;
  const label = `${productTitle(group)} ${packLabel(pack.packSize, pack.packSizeCode, pack.packCount)}`;
  const row = (name: string, value: string) => (
    <p className="flex items-baseline justify-between gap-2 text-xs">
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
        {row(t("rate"), rupees(line.rate))}
        {row(t("quantity"), line.quantity.toLocaleString("en-IN"))}
      </div>
      {/* under a line, the bin (not for a return's replaced item, which can't come out), then the pen */}
      <div className="flex items-center justify-end border-t border-chestnut/15 gap-1">
        {!kept(pack.productId) && (
          <button
            type="button"
            aria-label={`${t("remove")}: ${label}`}
            title={t("remove")}
            onClick={() => removeLine(line.rowId)}
            className={`${ICON_BUTTON} size-10 text-danger`}
          >
            <Trash2 className="size-4" aria-hidden />
          </button>
        )}
        <button
          type="button"
          aria-haspopup="dialog"
          aria-label={`${t("change")}: ${label}`}
          title={t("change")}
          onClick={() => setCardFor(line.rowId)}
          className={`${ICON_BUTTON} size-10`}
        >
          <Pencil className="size-4" aria-hidden />
        </button>
      </div>
    </li>
  );
}
