"use client";

import { useState } from "react";

import { PartyFace } from "../pickers/party-finder";
import { FixedPartyStage } from "../shared/fixed-party-stage";
import { PickedCard } from "../shared/picked-card";
import { WalkInEditPopup } from "../shared/walk-in-edit-popup";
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

// a walk-in in cash: who they are, and Edit opens their details in the two-part popup card (a new sale's too). Kept on
// this sale only and saved with it. With something still needed (their name and phone from ₹50,000) it's open already
function WalkIn() {
  const { buyer, setBuyer, buyerNeeded, buyerFixed, complete } = useSaleEdit();
  const [open, setOpen] = useState(() => !complete.customer);
  const billing = buyer.addresses.find((a) => a.isDefault) ?? buyer.addresses[0];
  return (
    <div className="flex flex-col gap-4">
      <PickedCard onEdit={() => setOpen(true)}>
        <PartyFace
          name={buyer.name || "–"}
          shortName={null}
          types={["customer"]}
          phone={buyer.phone || null}
          city={billing?.city || null}
          scrollChips
        />
      </PickedCard>
      {open && (
        <WalkInEditPopup
          initial={buyer}
          needed={buyerNeeded}
          fixed={buyerFixed}
          onSave={(d) => {
            setBuyer(d);
            setOpen(false);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}
