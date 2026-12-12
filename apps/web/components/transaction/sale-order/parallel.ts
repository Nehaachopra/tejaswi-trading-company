import { titleCase } from "~/lib/format";

import type { ProductGroup } from "../../product/products/product-tile";
import { packKey, packKeyLabel } from "./catalog";
import { type SaleOrderEditSeed, seedRows } from "./edit-seed";
import type { OrderRow } from "./state";

// Two people editing one order: while this form was open, another edit of the order was saved. At Save the order as this
// form had it (`basis`), as it is now (`live`) and this form's rows are compared, item by item. Only they changed it:
// asked once, all together (Accept, or Reject: back to this form's). Only this form did: nothing said. Both, differently: asked, one at a time

type Line = SaleOrderEditSeed["lines"][number];
type Names = { category: string; sub: string; brand: string; pack: string };

// what they changed and this form didn't: their quantity (an item added has no `was`, one removed no `now`)
export type TheirChange = { key: string; names: Names; was: number | null; now: number | null };

// what both changed: each quantity as still to go out (or come in); null: removed it (`was` null: both added it)
export type Clash = { key: string; names: Names; was: number | null; theirs: number | null; yours: number | null };
export type ClashAnswer = "theirs" | "yours";

export type ParallelEdit = {
  changes: TheirChange[];
  clashes: Clash[];
  // the form's rows once everything is answered (`accept`: their other changes taken, or not), and the order as they
  // now stand on
  settle: (answers: Record<string, ClashAnswer>, accept: boolean) => { rows: OrderRow[]; basis: Line[] };
};

// an item by its names and pack size (and its product, on an older order's row that named one)
const nameKey = (category: string, sub: string, pack: string) => `${category}|${sub}|${pack}`.toLowerCase();
const lineKey = (l: Line) => `${nameKey(l.category, l.subCategory, packKey(l))}|${l.productId ?? ""}`;
const namesOfLine = (l: Line): Names => ({
  category: titleCase(l.category),
  sub: titleCase(l.subCategory),
  brand: l.productId ? titleCase(l.title) : "",
  pack: packKeyLabel(packKey(l)),
});

// null when no other edit changed the order's items
export function parallelEdit({
  basis,
  live,
  rows,
  namesOf,
  products,
}: {
  basis: Line[];
  live: Line[];
  rows: OrderRow[];
  namesOf: (r: OrderRow) => Names;
  products: ProductGroup[];
}): ParallelEdit | null {
  const known = new Set(basis.map((b) => b.id));
  // each of the order's rows as it is now: itself, or the same item taken off and added again (a row of its own)
  const nowOf = new Map<string, Line>();
  for (const b of basis) {
    const l =
      live.find((x) => x.id === b.id) ?? live.find((x) => !known.has(x.id) && lineKey(x) === lineKey(b));
    if (l) nowOf.set(b.id, l);
  }
  if (live.length === basis.length && basis.every((b) => nowOf.get(b.id)?.id === b.id && nowOf.get(b.id)!.quantity === b.quantity))
    return null;

  const changes: TheirChange[] = [];
  const clashes: Clash[] = [];
  // what happens to each of the form's rows, and the rows put on the form, once the clashes are answered
  type Answer = (key: string) => ClashAnswer;
  const rowAfter = new Map<string, (r: OrderRow, answer: Answer, accept: boolean) => OrderRow | null>();
  const added: ((answer: Answer, accept: boolean) => OrderRow | null)[] = [];

  // a row of the order as the form holds one, with this many still to go out
  const rowOf = (l: Line, quantity: number): OrderRow | null => {
    const [row] = seedRows({ id: "", lines: [l] }, products);
    return row ? { ...row, quantity: String(quantity) } : null;
  };

  // items of the order now that this form never showed: added by them, or all gone out before and more ordered since
  const fresh: Line[] = live.filter((l) => {
    if (l.quantity <= l.moved) return false;
    const b = basis.find((x) => nowOf.get(x.id)?.id === l.id);
    return !b || (b.quantity <= b.moved && l.quantity !== b.quantity);
  });

  for (const b of basis) {
    const was = b.quantity - b.moved;
    if (was <= 0) continue;
    const l = nowOf.get(b.id);
    const row = rows.find((r) => r.fixed?.lineId === b.id);
    const yours = row ? Number(row.quantity) || 0 : null;
    const same = l !== undefined && l.quantity === b.quantity;
    // (what went out meanwhile is asked about on its own after this, so it's left out here)
    const theirs = l && (same || l.quantity > l.moved) ? l.quantity - b.moved : null;
    const names = namesOfLine(b);
    // (the same item under a row of its own now: this form's row goes on that one)
    const onto = (r: OrderRow): OrderRow => {
      const fixed = l && l.id !== b.id ? rowOf(l, 1)?.fixed : undefined;
      return fixed ? { ...r, fixed } : r;
    };
    // (kept as it is here, though they took it off: a new row of the order, unless some of it had gone out)
    const kept = (r: OrderRow): OrderRow => 
      l ? onto(r) : { ...r, groupKey: null, fixed: null, named: { category: names.category, sub: names.sub } };
    if (same) {
      if (row) rowAfter.set(row.key, onto);
      continue;
    }

    if (row) {
      if (yours === was) {
        changes.push({ key: b.id, names, was, now: theirs });
        rowAfter.set(row.key, (r, _, accept) => {
          if (!accept) return kept(r);
          return theirs === null ? null : { ...onto(r), quantity: String(theirs) };
        });
      } else if (yours === theirs) rowAfter.set(row.key, onto);
      else {
        clashes.push({ key: b.id, names, was, theirs, yours });
        rowAfter.set(row.key, (r, answer) => {
          if (answer(b.id) === "theirs") return theirs === null ? null : { ...onto(r), quantity: String(theirs) };
          return kept(r);
        });
      }
    } else if (theirs !== null) {
      // taken off here, changed by them
      clashes.push({ key: b.id, names, was, theirs, yours: null });
      added.push((answer) => (answer(b.id) === "theirs" ? rowOf(l!, theirs) : null));
    }
  }

  for (const l of fresh) {
    const theirs = l.quantity - l.moved;
    const names = namesOfLine(l);
    // the same item added here too: one row, never both added together
    const mine = rows.find((r) => {
      const n = namesOf(r);
      return !r.fixed && !l.productId && r.pack !== null && `${nameKey(n.category, n.sub, r.pack)}|` === lineKey(l);
    });
    if (!mine) {
      changes.push({ key: l.id, names, was: null, now: theirs });
      added.push((_, accept) => (accept ? rowOf(l, theirs) : null));
      continue;
    }
    const yours = Number(mine.quantity) || 0;
    if (yours !== theirs) clashes.push({ key: l.id, names, was: null, theirs, yours });
    rowAfter.set(mine.key, (r, answer) => {
      const row = rowOf(l, yours !== theirs && answer(l.id) === "yours" ? yours : theirs);
      return row ? { ...row, key: r.key } : r;
    });
  }

  return {
    changes,
    clashes,
    settle: (answers, accept) => {
      const answer: Answer = (key) => answers[key] ?? "theirs";
      return {
        rows: [
          ...rows.flatMap((r) => {
            const after = rowAfter.get(r.key);
            const row = after ? after(r, answer, accept) : r;
            return row ? [row] : [];
          }),
          ...added.flatMap((make) => make(answer, accept) ?? []),
        ],
        // (what had moved as this form last knew it: the rest is asked about next)
        basis: live.map((l) => ({ ...l, moved: basis.find((b) => nowOf.get(b.id)?.id === l.id)?.moved ?? l.moved })),
      };
    },
  };
}
