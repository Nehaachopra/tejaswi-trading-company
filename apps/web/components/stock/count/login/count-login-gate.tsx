"use client";

import { useRouter } from "next/navigation";

import { useCountLogin } from "~/providers/count-login";

import { CountLoginSheet } from "./count-login-sheet";

// the counting pages ask who's counting first (and again once the hour since the last count runs out); closing the
// popup without logging in goes back to the stock count
export function CountLoginGate({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { counter, loading } = useCountLogin();
  return (
    <>
      {children}
      <CountLoginSheet open={!loading && !counter} onClose={() => router.push("/stock/count")} />
    </>
  );
}
