// a pack's weighted average cost after packs come in (or, negative, go back): what was held at the old cost plus what
// moved at its own cost, over the quantity after; nothing held before takes the new cost as it is. Paise a pack
export function weightedCost(before: { quantity: number; cost: number | null }, moved: { quantity: number; value: number }) {
  const after = before.quantity + moved.quantity;
  if (after <= 0) return before.cost ?? 0;
  if (before.cost === null || before.quantity <= 0) return moved.quantity > 0 ? Math.round(moved.value / moved.quantity) : (before.cost ?? 0);
  return Math.max(0, Math.round((before.quantity * before.cost + moved.value) / after));
}

// a bill's value corrected later (`change`, in paise): what it changes on each pack still in stock, as if the bill had
// been right from the start. It falls on every pack held once the bill's came in (`heldThen`); packs sold since take
// their part with them, and each later bill's packs (`moved`, in +, refunded back −, leaving `after` held) mix it further
export function correctionPerPack(change: number, heldThen: number, later: { moved: number; after: number }[]) {
  let each = heldThen > 0 ? change / heldThen : 0;
  for (const l of later) {
    const before = l.after - l.moved;
    each = l.after > 0 && before > 0 ? (each * before) / l.after : 0;
  }
  return each;
}
