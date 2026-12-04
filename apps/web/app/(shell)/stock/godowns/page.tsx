import type { Metadata } from "next";

import { GodownsBoard } from "~/components/stock/godowns/godowns-board";
import { getSession } from "~/lib/session";

export const metadata: Metadata = { title: "Godowns · Tejaswi trading company" };

// what each godown holds, opened from Stock's Stock tile; admin and staff (the shell already checked for a session),
// admin-only parts inside
export default async function GodownsPage() {
  const session = await getSession();
  return <GodownsBoard isAdmin={session!.user.role === "admin"} />;
}
