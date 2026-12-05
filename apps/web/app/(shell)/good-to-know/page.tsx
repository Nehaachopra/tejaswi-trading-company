import type { Metadata } from "next";

import { GoodToKnow } from "~/components/good-to-know/good-to-know";

export const metadata: Metadata = { title: "Good to know · Tejaswi trading company" };

// how things work and the rules behind them (admin and staff)
export default function GoodToKnowPage() {
  return <GoodToKnow />;
}
