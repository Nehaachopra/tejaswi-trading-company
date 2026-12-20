"use client";

import { useState } from "react";

import { PartyFields } from "../../account/party/party-fields";
import { PartyFace } from "../pickers/party-finder";
import { FixedPartyStage } from "../shared/fixed-party-stage";
import { PickedCard } from "../shared/picked-card";
import { useSaleEdit } from "./state";

// an edit's customer stage, always there, as an edited purchase's supplier: who the sale is for with Edit for their
// details, no Change
export function CustomerStage() {
  const { sale, customerEdit, setCustomerEdit } = useSaleEdit();
  if (sale.customer)
    return (
      <FixedPartyStage
        side="customer"
        partyId={sale.customer.partyId}
        name={sale.customer.name}
        held={customerEdit}
        onHold={setCustomerEdit}
      />
    );
  return <WalkIn />;
}

// a walk-in in cash: who they are, and Edit opens their details under it (a cash sale's buyer form), kept on this sale
// only and saved with it. With something still needed (their name and phone from ₹50,000) it's open already
function WalkIn() {
  const { buyer, setBuyer, buyerNeeded, buyerFixed, complete, tried, setTried } = useSaleEdit();
  const [editing, setEditing] = useState(() => !complete.customer);
  const billing = buyer.addresses.find((a) => a.isDefault) ?? buyer.addresses[0];
  return (
    <div className="flex flex-col gap-4">
      {/* (Edit again folds the form, once nothing in it is missing) */}
      <PickedCard onEdit={() => setEditing((on) => !on || !complete.customer)}>
        <PartyFace
          name={buyer.name || "–"}
          shortName={null}
          types={["customer"]}
          phone={buyer.phone || null}
          city={billing?.city || null}
          scrollChips
        />
      </PickedCard>
      {editing && (
        <PartyFields
          draft={buyer}
          onChange={(patch) => setBuyer((d) => ({ ...d, ...patch }))}
          tried={tried}
          strict
          asksRemarks={false}
          asksShortName={false}
          asksPan={false}
          phoneOptional={!buyerNeeded}
          nameOptional={!buyerNeeded}
          fixedName={buyerFixed.name}
          fixedPhone={buyerFixed.phone}
          onAddressesOpen={() => setTried(false)}
          rows
          phoneFirst
        />
      )}
    </div>
  );
}
