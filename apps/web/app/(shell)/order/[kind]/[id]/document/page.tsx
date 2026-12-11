import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { OrderDocument } from "~/components/transaction/order/document";
import { getSession } from "~/lib/session";

export const metadata: Metadata = { title: "Order · Tejaswi trading company" };

// an order's document (a sale order's or a purchase order's), from the order's page (Download order, or Original in
// History): to see and print (save as PDF), with Back to the order's page. ?original=1: as first placed; ?download=1:
// the print opens by itself. Purchase orders are the admin's
export default async function OrderDocumentPage({
  params,
  searchParams,
}: {
  params: Promise<{ kind: string; id: string }>;
  searchParams: Promise<{ download?: string; original?: string }>;
}) {
  const { kind, id } = await params;
  if (kind !== "purchase" && kind !== "sale") notFound();
  const session = await getSession();
  if (kind === "purchase" && session!.user.role !== "admin") redirect("/order/sale");
  const query = await searchParams;
  return (
    <OrderDocument
      kind={kind}
      id={id}
      download={query.download === "1"}
      original={query.original === "1"}
      backTo={`/order/${kind}/${id}`}
    />
  );
}
