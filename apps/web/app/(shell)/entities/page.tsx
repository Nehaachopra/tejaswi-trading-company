import type { Metadata } from "next";

import { PartiesManager } from "~/components/entities/parties-manager";

export const metadata: Metadata = { title: "Entities · Tejaswi trading company" };

// every entity (parties, lenders, bank accounts) is edited here; the layout already checked for an admin session
export default function EntitiesPage() {
  return <PartiesManager />;
}
