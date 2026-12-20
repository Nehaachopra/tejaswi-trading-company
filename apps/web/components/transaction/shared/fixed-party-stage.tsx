"use client";

import { useState } from "react";

import { usePickableLedgers } from "~/providers/accounts";

import type { HeldPartyEdit } from "../../account/party/party-sheet";
import { PartyFace } from "../pickers/party-finder";
import { PartySearchView } from "./customer-stage";
import { PickedCard } from "./picked-card";

// an edit's customer or supplier stage: who the bill is for, as an arrival shows its order's supplier: no Change (the
// bill stays on their account), and Edit for the rest of their details, the name and phone only shown. Their
// details are kept by the edit and saved only with it
export function FixedPartyStage({
  side,
  partyId,
  name,
  held,
  onHold,
}: {
  side: "customer" | "supplier";
  partyId: string;
  name: string;
  // their details changed here, kept till the edit is saved
  held: HeldPartyEdit | null;
  onHold: (kept: HeldPartyEdit) => void;
}) {
  const search =
    side === "customer"
      ? // (anyone we sell to, whatever their type)
        ({ purpose: "receipt", receiptKind: "customer", payee: "buyer" } as const)
      : ({ purpose: "payment", receiptKind: null, paymentKind: "supplier" } as const);
  const found = usePickableLedgers({ ...search, partyId }, true);
  const [editing, setEditing] = useState(false);
  const read = found.ledgers[0];
  // (as changed here)
  const d = held?.draft;
  const home = d && (d.addresses.find((a) => a.isDefault) ?? d.addresses[0]);
  const ledger =
    d && read?.party
      ? { ...read, party: { ...read.party, shortName: d.shortName || null, city: home?.city || null } }
      : read;
  // still being read (or no longer active): their name on its own
  if (!ledger?.party)
    return (
      <PickedCard>
        <PartyFace name={name} shortName={null} types={[]} phone={null} city={null} scrollChips />
      </PickedCard>
    );
  return (
    <PartySearchView
      search={{
        ...search,
        scrollChips: true,
        value: { kind: "ledger", ledger },
        onChange: () => undefined,
        locked: true,
        // (never shown: nothing to search)
        placeholder: "",
        canAdd: false,
        onEdit: () => setEditing((on) => !on),
      }}
      editor={{
        open: editing,
        ledger,
        // (the card shows what's kept by itself)
        setLedger: () => undefined,
        hold: { kept: held, keep: onHold },
        close: () => setEditing(false),
        fixedPersonal: true,
        // Edit details: in a popup card (sale and purchase edits)
        popup: true,
      }}
    />
  );
}
