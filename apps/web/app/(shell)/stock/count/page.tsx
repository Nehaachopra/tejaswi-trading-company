import type { Metadata } from "next";

import { CountBoard } from "~/components/stock/count/count-board";

export const metadata: Metadata = { title: "Stock count · Tejaswi trading company" };

// the stock count calendar, today's progress and Start / Continue count; admin and staff (the shell already checked for
// a session). A coloured day opens its own page
export default function StockCountPage() {
  return <CountBoard />;
}
