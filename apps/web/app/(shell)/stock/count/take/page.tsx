import type { Metadata } from "next";

import { PAGE } from "~/components/ui/page-styles";

export const metadata: Metadata = { title: "Count stock · Tejaswi trading company" };

// counting a day's stock, godown by godown: designed next, so only the page's name for now
export default function TakeCountPage() {
  return (
    <main className={`${PAGE} pb-16`}>
      <h1 className="sr-only">Count stock</h1>
    </main>
  );
}
