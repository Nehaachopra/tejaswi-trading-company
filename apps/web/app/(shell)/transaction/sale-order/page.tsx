import type { Metadata } from "next";

import { SaleOrderForm } from "~/components/transaction/sale-order/form";
import { getSession } from "~/lib/session";

export const metadata: Metadata = { title: "New sale order · Tejaswi trading company" };

// a new sale order, as it's taken over the phone: rows, then the party; the admin's and staff's
export default async function NewSaleOrderPage() {
  const session = await getSession();
  return <SaleOrderForm isAdmin={session!.user.role === "admin"} />;
}
