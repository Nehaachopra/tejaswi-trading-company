import type { Metadata } from "next";

import { StockHome } from "~/components/stock/home/stock-home";

export const metadata: Metadata = { title: "Stock · Tejaswi trading company" };

// the figures across every godown, then the Stock and Stock count tiles
export default function StockPage() {
  return <StockHome />;
}
