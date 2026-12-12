"use client";

import { useEffect, useState } from "react";

import { trpc } from "~/trpc/client";
import { tabId } from "~/trpc/create-client";

// logging in: the code is asked for, then checked
export function useLoginCalls() {
  return {
    requestOtp: trpc.auth.requestOtp.useMutation(),
    verifyOtp: trpc.auth.verifyOtp.useMutation(),
  };
}

// logging out; the page says what happens after it worked or failed
export function useLogout(after: { onSuccess: () => void; onError: () => void }) {
  const m = trpc.auth.logout.useMutation(after);
  return { logout: () => m.mutate(), loggingOut: m.isPending };
}

// what other people (and this tab's jobs) change, as it happens: `onStarted` on every connect, `onData` with the
// scope of each change. The tab's id keeps its own changes from coming back to it. A connection that fails for good (the
// browser gives up on one refused while the server restarts) is made again after 5 seconds, till it works
export function useLiveChanges(handlers: { onStarted: () => void; onData: (change: { scope: string }) => void }) {
  const [failures, setFailures] = useState(0);
  const { reset } = trpc.live.changes.useSubscription(
    { tabId },
    { ...handlers, onError: () => setFailures((n) => n + 1) },
  );
  useEffect(() => {
    if (failures === 0) return;
    const again = setTimeout(reset, 5000);
    return () => clearTimeout(again);
    // (once for each failure)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failures]);
}
