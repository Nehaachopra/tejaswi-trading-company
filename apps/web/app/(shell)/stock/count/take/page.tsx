import type { Metadata } from "next";

import { CountLoginGate } from "~/components/stock/count/login/count-login-gate";
import { TakeCountBoard } from "~/components/stock/count/take/take-board";

export const metadata: Metadata = { title: "Count stock · Tejaswi trading company" };

// counting today's stock, godown by godown (any staff)
export default function TakeCountPage() {
  return (
    <CountLoginGate>
      <TakeCountBoard />
    </CountLoginGate>
  );
}
