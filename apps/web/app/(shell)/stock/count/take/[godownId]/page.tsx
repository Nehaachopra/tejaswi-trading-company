import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CountLoginGate } from "~/components/stock/count/login/count-login-gate";
import { CountGodownPage } from "~/components/stock/count/take/godown-count-page";
import { getSession } from "~/lib/session";

export const metadata: Metadata = { title: "Count stock · Tejaswi trading company" };

// one godown or office counted on its own page (any staff); once submitted, compared, the admin resolving
export default async function CountGodownRoute({
  params,
}: {
  params: Promise<{ godownId: string }>;
}) {
  const { godownId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(godownId)) notFound();
  const session = await getSession();
  return (
    <CountLoginGate>
      <CountGodownPage godownId={godownId} isAdmin={session!.user.role === "admin"} />
    </CountLoginGate>
  );
}
