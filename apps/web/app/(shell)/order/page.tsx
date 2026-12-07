import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { OrdersHub } from "~/components/orders/orders-hub";
import { getSession } from "~/lib/session";

export const metadata: Metadata = { title: "Orders · Tejaswi trading company" };

// Orders: a tile each for Sale orders and Purchase orders (the admin's); old links (?kind=purchase) go straight to theirs
export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ kind?: string }>;
}) {
  const { kind } = await searchParams;
  const session = await getSession();
  const isAdmin = session!.user.role === "admin";
  if (kind === "purchase" && isAdmin) redirect("/order/purchase");
  return <OrdersHub isAdmin={isAdmin} />;
}
