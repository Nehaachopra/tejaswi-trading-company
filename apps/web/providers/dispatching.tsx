"use client";

import { useEffect } from "react";

import { trpc } from "~/trpc/client";
import { tabId, url } from "~/trpc/create-client";

// this tab's word to the server, one after another (so a "left" never overtakes an "open" sent before it)
let said: Promise<unknown> = Promise.resolve();
const say = (word: () => Promise<unknown>) => {
  said = said.then(word).catch(() => {});
};

// a dispatch open on a sale order (null: none): the server is told when it opens, every 30 seconds while it's open, and
// when it's saved or left; a tab closed or refreshed tells it on the way out. Nothing waits for it, and a failure is
// nothing to say: it's only shown on the order
export function useSayDispatching(orderId: string | null) {
  const { client } = trpc.useUtils();
  useEffect(() => {
    if (!orderId) return;
    const here = () => say(() => client.live.dispatchOpen.mutate({ tabId, orderId }));
    const closing = () =>
      navigator.sendBeacon(
        `${url}/live.dispatchLeft`,
        new Blob([JSON.stringify({ tabId })], { type: "application/json" }),
      );
    here();
    const every = setInterval(here, 30_000);
    window.addEventListener("pagehide", closing);
    return () => {
      clearInterval(every);
      window.removeEventListener("pagehide", closing);
      say(() => client.live.dispatchLeft.mutate({ tabId }));
    };
  }, [orderId, client]);
}

// who is dispatching an order now (live): nobody, until it's read
export function useDispatching(enabled: boolean) {
  const q = trpc.live.dispatching.useQuery(undefined, { enabled });
  return { namesOf: (orderId: string) => q.data?.find((o) => o.orderId === orderId)?.names ?? [] };
}
