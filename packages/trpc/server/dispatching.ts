import { liveBus, type LiveChange } from "./live";

// who has a dispatch open on which sale order now, shown on the order's tile and page. Kept in memory only: an open
// dispatch says it's still there every 30 seconds, and one not heard from for a while (its tab closed, the phone off) is
// dropped. After a restart each is back at its next word. One API process, as the live bus
type Open = { orderId: string; userId: string; name: string; drop: NodeJS.Timeout };
const open = new Map<string, Open>();

// (a tab in the background may be let to speak only once a minute)
const GONE_AFTER_MS = 130_000;

// tell every tab to read the list again
function tell() {
  liveBus.emit("change", { scope: "live", path: "live.dispatching", tabId: null } satisfies LiveChange);
}

// a dispatch is open in a tab: new, or still there
export function dispatchOpen(tabId: string, orderId: string, user: { id: string; name: string }) {
  const key = `${user.id}|${tabId}`;
  const had = open.get(key);
  clearTimeout(had?.drop);
  const drop = setTimeout(() => dispatchLeft(tabId, user.id), GONE_AFTER_MS);
  drop.unref();
  open.set(key, { orderId, userId: user.id, name: user.name, drop });
  if (had?.orderId !== orderId) tell();
}

// saved, left or closed
export function dispatchLeft(tabId: string, userId: string) {
  const key = `${userId}|${tabId}`;
  const had = open.get(key);
  if (!had) return;
  clearTimeout(had.drop);
  open.delete(key);
  tell();
}

// each order being dispatched with who is, first come first; one person with two tabs once
export function dispatchingNow() {
  const orders = new Map<string, Map<string, string>>();
  for (const o of open.values()) {
    const people = orders.get(o.orderId) ?? new Map<string, string>();
    people.set(o.userId, o.name);
    orders.set(o.orderId, people);
  }
  return [...orders].map(([orderId, people]) => ({ orderId, names: [...people.values()] }));
}
