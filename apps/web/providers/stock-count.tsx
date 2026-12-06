"use client";

import { trpc } from "~/trpc/client";

import { needsCountLogin } from "./count-login";

// a count action refused because the count login ran out: it is read again, so its popup asks who is counting
function useLoginLost() {
  const utils = trpc.useUtils();
  return (error: unknown) => {
    if (needsCountLogin(error)) void utils.auth.countLogin.invalidate();
  };
}

// a month's finished counts, each day matched or mismatched ("YYYY-MM")
export function useCountMonth(month: string) {
  const q = trpc.inventory.stockCount.month.useQuery({ month });
  return { days: q.data ?? [], loading: q.isPending, loadFailed: q.isError };
}

// today's count: not begun, going on or done, and how many godowns are submitted of how many
export function useTodayCount() {
  const q = trpc.inventory.stockCount.today.useQuery();
  return { today: q.data, loading: q.isPending, loadFailed: q.isError };
}

// one finished count's day by godown (asked only once a day is tapped)
export function useCountDay(date: string | null) {
  const q = trpc.inventory.stockCount.day.useQuery({ date: date ?? "" }, { enabled: !!date });
  return { day: q.data, loading: q.isPending, loadFailed: q.isError };
}

// resolving a mismatch, and the calendar, today and the day read again after it
export function useResolveCount() {
  const utils = trpc.useUtils();
  const onError = useLoginLost();
  const resolve = trpc.inventory.stockCount.resolve.useMutation({ onError });
  return {
    resolve: resolve.mutateAsync,
    resolving: resolve.isPending,
    refresh: () => {
      void utils.inventory.stockCount.invalidate();
      void utils.inventory.stock.byGodown.invalidate();
    },
  };
}

// the count line a sale or purchase from Resolve settles (asked only with ?countLine=): its pack size, the counted
// godown and how many are left to settle
export function useCountLine(id: string | null) {
  const q = trpc.inventory.stockCount.line.useQuery({ id: id ?? "" }, { enabled: !!id, retry: false });
  return { countLine: q.data ?? null, loadFailed: q.isError };
}

// counting today (any staff): every godown to count, its tags, how many pack sizes and where it stands
export function useTakeCount() {
  const q = trpc.inventory.stockCount.take.useQuery();
  return { take: q.data, loading: q.isPending, loadFailed: q.isError };
}

// a godown opened to count: its pack sizes with what's typed so far (not begun yet: what the app holds there, empty)
export function useCountingGodown(godownId: string) {
  const q = trpc.inventory.stockCount.godown.useQuery({ godownId });
  return { godown: q.data, loading: q.isPending, loadFailed: q.isError };
}

// counting's actions: a count saved as typed, pack sizes added, a godown submitted, the day cancelled; each reads the
// count (and the Stock page) again after
export function useCountActions() {
  const utils = trpc.useUtils();
  const onError = useLoginLost();
  const refresh = () => {
    void utils.inventory.stockCount.invalidate();
    void utils.inventory.stock.byGodown.invalidate();
  };
  // (the first count begins the godown, which locks it: its page then offers Cancel and no way back)
  const setCount = trpc.inventory.stockCount.setCount.useMutation({
    onSuccess: (_, { godownId }) => {
      void utils.inventory.stockCount.take.invalidate();
      void utils.inventory.stockCount.godown.invalidate({ godownId });
    },
    onError,
  });
  const addProducts = trpc.inventory.stockCount.addProduct.useMutation({ onSuccess: refresh, onError });
  const remove = trpc.inventory.stockCount.removeProduct.useMutation({ onSuccess: refresh, onError });
  const submit = trpc.inventory.stockCount.submitGodown.useMutation({ onSuccess: refresh, onError });
  const cancel = trpc.inventory.stockCount.cancel.useMutation({ onSuccess: refresh, onError });
  const cancelGodown = trpc.inventory.stockCount.cancelGodown.useMutation({ onSuccess: refresh, onError });
  // a paused godown's counts kept: it locks again
  const resumeGodown = trpc.inventory.stockCount.resumeGodown.useMutation({ onSuccess: refresh, onError });
  return {
    saveCount: setCount.mutateAsync,
    addProducts: addProducts.mutateAsync,
    adding: addProducts.isPending,
    removeProduct: remove.mutateAsync,
    removing: remove.isPending,
    submit: submit.mutateAsync,
    submitting: submit.isPending,
    cancel: cancel.mutateAsync,
    cancelling: cancel.isPending,
    cancelGodown: cancelGodown.mutateAsync,
    cancellingGodown: cancelGodown.isPending,
    resumeGodown: resumeGodown.mutateAsync,
    resuming: resumeGodown.isPending,
  };
}

// a godown submitted today, compared at once: App, Counted, Difference (asked only once it's submitted)
export function useSubmittedGodown(godownId: string, submitted: boolean) {
  const q = trpc.inventory.stockCount.submittedGodown.useQuery({ godownId }, { enabled: submitted });
  return { compared: q.data, loading: q.isPending, loadFailed: q.isError };
}
