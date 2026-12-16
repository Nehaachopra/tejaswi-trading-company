"use client";

import { type HeldPartyEdit, PartyEdit } from "../../account/party/party-sheet";
import { type Pickable } from "../pickers/ledger-picker";

// a picked party's details changed right here; the saved name, phone and town then show on what's picked. Their type
// isn't asked here (salary asks it, since an employee's pay sits under it)
export function PartyEditor({
  ledger,
  setLedger,
  close,
  asksTypes = false,
  rows = false,
  hold = null,
  fixedPersonal = false,
}: {
  // the name and phone only shown (an arrival on a purchase order: the order's supplier)
  fixedPersonal?: boolean;
  // the changes kept by the form and saved only with it (a sale's customer), not at once
  hold?: { kept: HeldPartyEdit | null; keep: (kept: HeldPartyEdit) => void } | null;
  ledger: Pickable;
  setLedger: (ledger: Pickable) => void;
  close: () => void;
  asksTypes?: boolean;
  // label left, box or dropdown right, as a payment's new supplier
  rows?: boolean;
}) {
  return (
    <PartyEdit
      partyId={ledger.referenceId!}
      asksTypes={asksTypes}
      rows={rows}
      // as rows (a transaction's stage): laid out as its new party is
      newPartyLook={rows}
      fixedPersonal={fixedPersonal}
      onCancel={close}
      held={hold?.kept?.draft ?? null}
      onHold={
        hold
          ? (kept) => {
              close();
              hold.keep(kept);
              // what's picked reads as changed: the new name, phone and town
              const d = kept.draft;
              const home = d.addresses.find((a) => a.isDefault) ?? d.addresses[0];
              setLedger({
                ...ledger,
                party: { ...ledger.party!, name: d.name, shortName: d.shortName || null, phone: d.phone || null, city: home?.city || null, hasPan: !!d.pan },
              });
            }
          : undefined
      }
      onSaved={(saved) => {
        close();
        const home = saved.addresses.find((a) => a.isDefault) ?? saved.addresses[0];
        setLedger({
          ...ledger,
          party: {
            ...ledger.party!,
            name: saved.name,
            shortName: saved.shortName,
            phone: saved.phone,
            city: home?.city ?? null,
            upiIds: saved.upiIds,
            hasPan: !!saved.pan,
          },
        });
      }}
    />
  );
}
