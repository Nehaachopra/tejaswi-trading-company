import type { Metadata } from "next";

import { PAGE } from "~/components/ui/page-styles";

export const metadata: Metadata = { title: "Stock count · Tejaswi trading company" };

// the day's count and its calendar: designed next, so only the page's name for now
export default function StockCountPage() {
  return (
    <main className={`${PAGE} pb-16`}>
      <h1 className="sr-only">Stock count</h1>
    </main>
  );
}
