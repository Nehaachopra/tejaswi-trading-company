// a godown a cart line has packs placed in (going in or out) that is being counted now, and not yet said to have
// moved before its count began (`early`): the line can't be saved till that's answered. The first such godown, else null
export function lockedPart<S extends { godownId: string; counting: boolean }>(
  parts: Record<string, string>,
  spots: S[],
  early?: (godownId: string) => boolean,
): S | null {
  return spots.find((g) => g.counting && (Number(parts[g.godownId]) || 0) > 0 && !early?.(g.godownId)) ?? null;
}

// the key a pack size's part in a godown is remembered by once said to have moved before the godown's count began
// (a return's line has two: its packs going out, and its replacement coming in)
export const earlyKey = (productId: string, godownId: string, way: "out" | "in" | "" = "") => `${productId}|${godownId}|${way}`;

// the first cart line with a locked godown in it, with that godown: Next and Save open its card (which resets it)
export function firstLocked<S extends { name: string; office?: boolean }>(
  found: { id: string; name: string; spot: S | null }[],
): { id: string; name: string; spot: S } | null {
  const hit = found.find((f) => f.spot !== null);
  return hit ? { id: hit.id, name: hit.name, spot: hit.spot! } : null;
}
