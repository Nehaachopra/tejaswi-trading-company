import { TRPCError } from "@trpc/server";

import { toPaise } from "../accounts/money";

// the figures of each item, all in paise: its value after its own discount, GST on that value, and its share of the
// whole-order discount (spread by value, the last item taking what rounding leaves). The order discount comes off the
// total after GST, so GST is on each item's full value; it can't be more than the items' value before GST
export function priceLines(lines: { quantity: number; rate: number; discount: number; gstRate: number }[], orderDiscount: number) {
  const values = lines.map((l) => l.quantity * toPaise(l.rate) - toPaise(l.discount));
  const subtotal = values.reduce((a, b) => a + b, 0);
  const off = toPaise(orderDiscount);
  if (off > subtotal) throw new TRPCError({ code: "BAD_REQUEST", message: "The order discount can't be more than the items' value." });
  let left = off;
  const priced = values.map((value, i) => {
    const share = i === values.length - 1 ? left : subtotal === 0 ? 0 : Math.round((off * value) / subtotal);
    left -= share;
    const gst = Math.round((value * lines[i]!.gstRate) / 100);
    return { value, share, gst };
  });
  const gst = priced.reduce((a, p) => a + p.gst, 0);
  return { priced, subtotal, off, gst, total: subtotal - off + gst };
}
