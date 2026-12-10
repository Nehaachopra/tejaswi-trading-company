import type { Metadata } from "next";

import { TrialBalance } from "~/components/statements/trial-balance";

export const metadata: Metadata = { title: "Trial balance · Tejaswi trading company" };

// every ledger's balance today, Debit and Credit; the layout already checked for an admin session
export default function TrialBalancePage() {
  return <TrialBalance />;
}
