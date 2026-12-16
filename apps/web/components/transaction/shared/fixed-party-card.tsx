"use client";

import { usePickableLedgers } from "~/providers/accounts";

import { PartyFace, PartyPick } from "../pickers/party-finder";
import { PickedCard } from "./picked-card";

// an edit's customer or supplier: who the bill is for, as a picked party shows them, fixed (no Edit, no Change: the bill
// stays on their account). A walk-in sale: the buyer's name and phone as typed on it
export function FixedPartyCard({
  side,
  partyId,
  name,
  phone = null,
}: {
  side: "customer" | "supplier";
  partyId: string | null;
  name: string;
  phone?: string | null;
}) {
  const found = usePickableLedgers(
    side === "customer"
      ? { purpose: "receipt", receiptKind: "customer", partyId }
      : { purpose: "payment", receiptKind: null, paymentKind: "supplier", partyId },
    !!partyId,
  );
  const ledger = partyId ? found.ledgers[0] : undefined;
  return (
    <PickedCard>
      {ledger?.party ? (
        <PartyPick ledger={ledger} party={ledger.party} />
      ) : (
        <PartyFace name={name} shortName={null} types={[]} phone={phone} city={null} />
      )}
    </PickedCard>
  );
}
