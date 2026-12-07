import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { OrdersBoard } from "~/components/orders/board";
import { getSession } from "~/lib/session";

export const metadata: Metadata = { title: "Orders · Tejaswi trading company" };

// Sale orders or Purchase orders, each its own page under Orders in the sidebar; purchase orders are the admin's
export default async function OrdersPage({ params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  if (kind !== "purchase" && kind !== "sale") notFound();
  const session = await getSession();
  if (kind === "purchase" && session!.user.role !== "admin") redirect("/order/sale");
  return <OrdersBoard key={kind} kind={kind} />;
}
