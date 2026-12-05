"use client";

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
