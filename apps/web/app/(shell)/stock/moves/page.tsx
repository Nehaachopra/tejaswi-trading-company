import type { Metadata } from "next";

import { MovesPage } from "~/components/stock/moves/moves-page";

export const metadata: Metadata = { title: "Moves · Tejaswi trading company" };

// the move history, opened from See moves on Stock; admin and staff (the shell already checked for a session)
export default function StockMovesPage() {
  return <MovesPage />;
}
