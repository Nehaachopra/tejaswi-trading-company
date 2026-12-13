import { TRPCError } from "@trpc/server";

import type { SeenLinesModel } from "./model";

// the order must still be as Edit showed it (its row locked): one saved or dispatched meanwhile is refused, and the form
// asks about what changed instead of writing over it
export function assertSeen(seen: SeenLinesModel, rows: { id: string; quantity: number; moved: number }[]) {
  if (!seen) return;
  const was = new Map(seen.map((l) => [l.lineId, l]));
  const same = was.size === rows.length && rows.every((r) => was.get(r.id)?.quantity === r.quantity && was.get(r.id)?.moved === r.moved);
  if (!same) throw new TRPCError({ code: "CONFLICT", message: "This order was changed meanwhile." });
}
