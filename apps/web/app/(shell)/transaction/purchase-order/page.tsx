import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { SaleOrderForm } from "~/components/transaction/sale-order/form";
import { getSession } from "~/lib/session";

export const metadata: Metadata = { title: "New purchase order · Tejaswi trading company" };

// a new purchase order, made as a sale order is: rows, then the supplier; the admin's only (staff go back to the list
// of transactions)
export default async function NewPurchaseOrderPage() {
  const session = await getSession();
  if (session!.user.role !== "admin") redirect("/transaction");
  return <SaleOrderForm kind="purchase" isAdmin />;
}
