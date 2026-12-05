"use client";

import { useEffect, useState } from "react";

import { trpc } from "~/trpc/client";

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
  const resolve = trpc.inventory.stockCount.resolve.useMutation();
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

// a godown opened to count: begun (locked) first if it isn't, then its pack sizes with what's typed so far
export function useCountingGodown(godownId: string, begin: boolean) {
  const utils = trpc.useUtils();
  const start = trpc.inventory.stockCount.startGodown.useMutation({
    onSuccess: () => void utils.inventory.stockCount.invalidate(),
  });
  const [started, setStarted] = useState(!begin);
  useEffect(() => {
    if (!begin) return;
    start.mutate({ godownId }, { onSuccess: () => setStarted(true) });
    // (once per godown opened)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [godownId, begin]);
  const q = trpc.inventory.stockCount.godown.useQuery({ godownId }, { enabled: started });
  return { godown: q.data, loading: !q.data && !q.isError && !start.isError, loadFailed: q.isError || start.isError };
}

// counting's actions: a count saved as typed, pack sizes added, a godown submitted, the day cancelled; each reads the
// count (and the Stock page's locks) again after
export function useCountActions() {
  const utils = trpc.useUtils();
  const refresh = () => {
    void utils.inventory.stockCount.invalidate();
    void utils.inventory.stock.byGodown.invalidate();
  };
  const setCount = trpc.inventory.stockCount.setCount.useMutation();
  const addProducts = trpc.inventory.stockCount.addProduct.useMutation({ onSuccess: refresh });
  const submit = trpc.inventory.stockCount.submitGodown.useMutation({ onSuccess: refresh });
  const cancel = trpc.inventory.stockCount.cancel.useMutation({ onSuccess: refresh });
  return {
    saveCount: setCount.mutateAsync,
    addProducts: addProducts.mutateAsync,
    adding: addProducts.isPending,
    submit: submit.mutateAsync,
    submitting: submit.isPending,
    cancel: cancel.mutateAsync,
    cancelling: cancel.isPending,
  };
}
