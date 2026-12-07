import type { Metadata } from "next";

import { GodownPage } from "~/components/stock/godowns/godown-page";
import { getSession } from "~/lib/session";

export const metadata: Metadata = { title: "Stock · Tejaswi trading company" };

// one godown's products, opened from its tile on Stock; admin and staff, Edit details the admin's
export default async function StockGodownPage({
  params,
}: {
  params: Promise<{ godownId: string }>;
}) {
  const { godownId } = await params;
  const session = await getSession();
  return <GodownPage godownId={godownId} isAdmin={session!.user.role === "admin"} />;
}
