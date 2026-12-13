import type { DispatchLeftInputModel, DispatchOpenInputModel } from "./model";

type Open = { orderId: string; userId: string; name: string; drop: NodeJS.Timeout };

// (a tab in the background may be let to speak only once a minute)
const GONE_AFTER_MS = 130_000;

// who has a dispatch open on which sale order now, shown on the order's tile and page. Kept in memory only: an open
// dispatch says it's still there every 30 seconds, and one not heard from for a while (its tab closed, the phone off) is
// dropped. After a restart each is back at its next word. One API process, as the live bus
export default class DispatchingService {
  private readonly open = new Map<string, Open>();

  // `changed`: called when who is dispatching changes, so every tab reads the list again
  constructor(private readonly changed: () => void) {}

  // a dispatch is open in a tab: new, or still there
  opened({ tabId, orderId }: DispatchOpenInputModel, user: { id: string; name: string }) {
    const key = `${user.id}|${tabId}`;
    const had = this.open.get(key);
    clearTimeout(had?.drop);
    const drop = setTimeout(() => this.left({ tabId }, user.id), GONE_AFTER_MS);
    drop.unref();
    this.open.set(key, { orderId, userId: user.id, name: user.name, drop });
    if (had?.orderId !== orderId) this.changed();
  }

  // saved, left or closed
  left({ tabId }: DispatchLeftInputModel, userId: string) {
    const key = `${userId}|${tabId}`;
    const had = this.open.get(key);
    if (!had) return;
    clearTimeout(had.drop);
    this.open.delete(key);
    this.changed();
  }

  // each order being dispatched with who is, first come first; one person with two tabs once
  now() {
    const orders = new Map<string, Map<string, string>>();
    for (const o of this.open.values()) {
      const people = orders.get(o.orderId) ?? new Map<string, string>();
      people.set(o.userId, o.name);
      orders.set(o.orderId, people);
    }
    return [...orders].map(([orderId, people]) => ({ orderId, names: [...people.values()] }));
  }
}
