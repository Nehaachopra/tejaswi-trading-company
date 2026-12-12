import { TRPCError } from "@trpc/server";
import { z } from "zod";

// an order's rows as Edit last showed them: each row's id, how many were ordered and how many had moved (gone out, or
// arrived). None: not checked
export const seenLinesModel = z
  .array(z.object({ lineId: z.string().uuid(), quantity: z.number().int(), moved: z.number().int() }))
  .max(500)
  .nullable()
  .default(null);

// the order must still be as Edit showed it (its row locked): one saved or dispatched meanwhile is refused, and the form
// asks about what changed instead of writing over it
export function assertSeen(seen: z.infer<typeof seenLinesModel>, rows: { id: string; quantity: number; moved: number }[]) {
  if (!seen) return;
  const was = new Map(seen.map((l) => [l.lineId, l]));
  const same = was.size === rows.length && rows.every((r) => was.get(r.id)?.quantity === r.quantity && was.get(r.id)?.moved === r.moved);
  if (!same) throw new TRPCError({ code: "CONFLICT", message: "This order was changed meanwhile." });
}
