import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { OrderDocument } from "~/components/transaction/order/document";

export const metadata: Metadata = { title: "Sale order · Tejaswi trading company" };

// a sale order's document, from the order's page (Download order, or Original in History): to see and print (save as
// PDF), with Back to the order's page. ?original=1: as first placed; ?download=1: the print opens by itself
export default async function OrderDocumentPage({
  params,
  searchParams,
}: {
  params: Promise<{ kind: string; id: string }>;
  searchParams: Promise<{ download?: string; original?: string }>;
}) {
  const { kind, id } = await params;
  if (kind !== "sale") notFound();
  const query = await searchParams;
  return (
    <OrderDocument
      kind="sale"
      id={id}
      download={query.download === "1"}
      original={query.original === "1"}
      backTo={`/order/sale/${id}`}
    />
  );
}
