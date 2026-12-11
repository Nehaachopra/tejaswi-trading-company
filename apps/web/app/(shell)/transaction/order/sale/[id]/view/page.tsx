import type { Metadata } from "next";

import { OrderDocument } from "~/components/transaction/order/document";

export const metadata: Metadata = { title: "Sale order · Tejaswi trading company" };

// a sale order as a document, to print or save as a PDF and share with the customer; admin and staff
export default async function SaleOrderViewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ download?: string; original?: string }>;
}) {
  const { id } = await params;
  const query = await searchParams;
  // ?original=1: the order as first placed (its edits undone)
  return <OrderDocument kind="sale" id={id} download={query.download === "1"} original={query.original === "1"} />;
}
