import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { DUE_KINDS, type DueKind } from "~/components/dues/due-kinds";
import { DuesBoard } from "~/components/dues/dues-board";

export const metadata: Metadata = { title: "Dues · Tejaswi trading company" };

// one kind's dues (Debtors, Creditors, Lenders, Borrowers), each its own page from the sidebar; the layout already
// checked for an admin session
export default async function DuesKindPage({ params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  if (!DUE_KINDS.includes(kind as DueKind)) notFound();
  return <DuesBoard kind={kind as DueKind} />;
}
