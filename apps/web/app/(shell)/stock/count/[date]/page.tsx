import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CountDayPage } from "~/components/stock/count/count-day";
import { getSession } from "~/lib/session";

export const metadata: Metadata = { title: "Stock count · Tejaswi trading company" };

// one finished count's day ("YYYY-MM-DD"), opened from the calendar; admin and staff, resolving a mismatch the admin's
export default async function StockCountDayPage({ params }: { params: Promise<{ date: string }> }) {
  const { date } = await params;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) notFound();
  const session = await getSession();
  return <CountDayPage date={date} isAdmin={session!.user.role === "admin"} />;
}
