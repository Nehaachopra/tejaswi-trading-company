import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { OrderDocument } from "~/components/transaction/order/document";
import { getSession } from "~/lib/session";

export const metadata: Metadata = { title: "Purchase order · Tejaswi trading company" };

// a purchase order as a document, to print or save as a PDF and share with the supplier; the admin's
export default async function PurchaseOrderViewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ download?: string }>;
}) {
  const session = await getSession();
  if (session!.user.role !== "admin") redirect("/");
  const { id } = await params;
  return <OrderDocument kind="purchase" id={id} download={(await searchParams).download === "1"} />;
}
