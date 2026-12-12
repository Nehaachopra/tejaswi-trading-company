// what changed for the cart's items since the sale last read its stock and prices: asked about, an item at a time, when
// Cart is tapped, at the cart's Next and at Save (Save: only what can't be sold any more, never a price)

import { parseAmount } from "~/lib/price";

import type { Pack } from "../../product/products/product-tile";

// one item's change, the figure as it was and as it is now. `stock`: the cart has more than is free to sell now (none
// free: it can only come out); `godown`: enough is free, but a godown it was placed in no longer holds its part;
// `price`: the saved price with GST changed, and isn't the item's price; `inactive`: switched off on the products page.
// A dispatch's: `order`: the cart has more than the order still waits for; `dropped`: the order doesn't have it any more
export type SaleChange = {
  productId: string;
  kind: "inactive" | "stock" | "godown" | "price" | "order" | "dropped";
  was: number;
  now: number;
  // the item's own quantity (a godown: the part placed there), or its price with GST
  yours: number;
  // (its name, and whether it's an office)
  godown?: string;
  office?: boolean;
  godownId?: string;
  // on an order: how many of it someone else dispatched meanwhile (0: none)
  sent?: number;
  // `order`: how many were ordered in all, gone out or not
  ordered?: number;
  // `order`: the any-brand item it goes on, and the products the cart sends for it
  lineId?: string | null;
  members?: string[];
};

// a cart line as the check reads it
type Line = {
  productId: string;
  newPrice: string;
  quantity: string;
  godowns: Record<string, string>;
  // a return's replaced item: never changed here
  fixedRate?: number;
};

export function changesOf({
  lines,
  now,
  free,
  held,
  godownOf,
  wasFree,
  wasPrice,
  askPrice,
}: {
  lines: Line[];
  // the active products as they are now
  now: Map<string, Pack>;
  // how many of one this sale can take now, and what a godown holds of it now
  free: (pack: Pack) => number;
  held: (productId: string, godownId: string) => number;
  godownOf: (godownId: string) => { godown: string; office: boolean };
  // as the sale last read them
  wasFree: (productId: string) => number;
  wasPrice: (productId: string) => number | null;
  askPrice: boolean;
}): SaleChange[] {
  return lines.flatMap((l): SaleChange[] => {
    if (l.fixedRate != null) return [];
    const { productId } = l;
    const quantity = Number(l.quantity) || 0;
    const pack = now.get(productId);
    if (!pack) return [{ productId, kind: "inactive", was: 0, now: 0, yours: quantity }];
    if (quantity > free(pack))
      return [{ productId, kind: "stock", was: wasFree(productId), now: Math.max(0, free(pack)), yours: quantity }];
    // the first godown that holds less than what's placed in it
    const short = Object.entries(l.godowns).find(([id, v]) => (Number(v) || 0) > held(productId, id));
    if (short) {
      const [id, v] = short;
      return [{ productId, kind: "godown", was: 0, now: held(productId, id), yours: Number(v), godownId: id, ...godownOf(id) }];
    }
    const was = wasPrice(productId);
    const price = pack.priceAfterGst;
    const yours = parseAmount(l.newPrice) ?? was;
    if (askPrice && was !== null && price !== null && yours !== null && price !== was && yours !== price)
      return [{ productId, kind: "price", was, now: price, yours }];
    return [];
  });
}

// ---- a dispatch: how the cart counts on its order, as the server counts it. A product goes on its own item first, and
// what's past that on the any-brand item of its sub-category and pack size, when the order has one

type OrderLine = { id: string; productId: string | null; quantity: number; delivered: number };
type Past = { productId: string; lineId: string | null; members: string[]; now: number; yours: number };
const waits = (l: OrderLine | undefined) => (l ? Math.max(0, l.quantity - l.delivered) : 0);

// each item the cart sends more of than the order waits for. `now`: how many it does wait for; `yours`: what the cart
// sends. Products not on the order aren't counted
export function pastOrder<L extends OrderLine>(
  lines: Pick<Line, "productId" | "quantity">[],
  order: L[],
  sameSize: (line: L, productId: string) => boolean,
): Past[] {
  const past: Past[] = [];
  const open = new Map<string, { line: L; members: { productId: string; own: number; extra: number }[] }>();
  for (const { productId, quantity } of lines) {
    const named = order.find((l) => l.productId === productId);
    const any = order.find((l) => l.productId === null && sameSize(l, productId));
    if (!named && !any) continue;
    const own = waits(named);
    const extra = (Number(quantity) || 0) - own;
    if (extra <= 0) continue;
    if (!any) past.push({ productId, lineId: null, members: [productId], now: own, yours: own + extra });
    else {
      const at = open.get(any.id) ?? { line: any, members: [] };
      at.members.push({ productId, own, extra });
      open.set(any.id, at);
    }
  }
  for (const { line, members } of open.values()) {
    const sent = members.reduce((a, m) => a + m.extra, 0);
    if (sent <= waits(line)) continue;
    // (one product only: with what goes on its own item)
    const own = members.length === 1 ? members[0]!.own : 0;
    past.push({
      productId: members[0]!.productId,
      lineId: line.id,
      members: members.map((m) => m.productId),
      now: waits(line) + own,
      yours: sent + own,
    });
  }
  return past;
}

// how many the order waited for of such an item, as the sale last read it
export function leftOn<L extends OrderLine>(past: Past, order: L[], sameSize: (line: L, productId: string) => boolean) {
  const own = past.members.length === 1 ? waits(order.find((l) => l.productId === past.productId)) : 0;
  return own + waits(order.find((l) => l.productId === null && sameSize(l, past.productId)));
}

// how many of such an item were ordered in all, those already sent counted
export function orderedOn<L extends OrderLine>(past: Past, order: L[], sameSize: (line: L, productId: string) => boolean) {
  const own = past.members.length === 1 ? (order.find((l) => l.productId === past.productId)?.quantity ?? 0) : 0;
  return own + (order.find((l) => l.productId === null && sameSize(l, past.productId))?.quantity ?? 0);
}
