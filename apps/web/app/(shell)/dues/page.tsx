import { redirect } from "next/navigation";

import { DUE_KINDS, type DueKind } from "~/components/dues/due-kinds";

// /dues has no page of its own: it opens the kind in the link (an old ?kind= link), else Debtors
export default async function DuesPage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const { kind } = await searchParams;
  redirect(`/dues/${DUE_KINDS.includes(kind as DueKind) ? kind : "debtor"}`);
}
