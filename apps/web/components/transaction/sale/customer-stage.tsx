"use client";

import { useState } from "react";

import { emptyDraft, type PartyDraft, PartyFields } from "../../account/party/party-fields";
import { PartyFace } from "../pickers/party-finder";
import { AddressOnlyView, MatchBox, PartySearchView, PersonalRows } from "../shared/customer-stage";
import { PickedCard } from "../shared/picked-card";
import { WalkInEditPopup } from "../shared/walk-in-edit-popup";
import { useSaleEntry } from "./state";

// a sale's customer stage, on the shared one: a search over the customers, the picked one with Edit and Change (the
// admin edits their details right here). + New party asks the details right here: on credit a new customer's, as a
// payment adds someone (the admin's); for cash the same form (no short name or PAN), kept on the sale only. Cash under
// ₹50,000: that form on its own (name and phone optional), with Change to search a saved customer instead
export function CustomerStage() {
  const {
    t,
    tc,
    kind,
    isAdmin,
    complete,
    buyerName,
    setBuyerName,
    buyerPhone,
    setBuyerPhone,
    buyerEmail,
    setBuyerEmail,
    buyerNeeded,
    addresses,
    setAddresses,
    findSaved,
    customer,
    setCustomer,
    newParty,
    setNewParty,
    editingCustomer,
    setEditingCustomer,
    customerEdit,
    setCustomerEdit,
    matched,
    tried,
    setTried,
    orderLocked,
    orderBuyer,
    order,
    walkIn,
  } = useSaleEntry();
  const picked = customer?.kind === "ledger" ? customer.ledger : null;
  // (Change: find a saved customer instead)
  if (walkIn) return <CashBuyer onChange={findSaved} />;
  return (
    <PartySearchView
      search={{
        scrollChips: true,
        purpose: "receipt",
        receiptKind: "customer",
        // anyone we deal with, not only customers (suppliers, Others, agents, employees); their type stays as it is
        payee: "buyer",
        value: customer,
        onChange: (c) => {
          setCustomer(c);
          setEditingCustomer(false);
          // (an edited walk-in sale: the sale's name, phone and addresses again)
          if (c?.kind === "party") setNewParty(emptyDraft());
        },
        // a cash buyer is only kept on the sale, so anyone may type one; a new customer on credit is the admin's
        canAdd: isAdmin || kind === "cash",
        // a dispatch on an order goes to who it's for: its customer, or (kept by name) the one of ours with its phone
        locked: (orderLocked || orderBuyer) && customer?.kind === "ledger",
        onEdit: isAdmin && picked?.party ? () => setEditingCustomer((on) => !on) : undefined,
        placeholder: tc("hints.from"),
      }}
      editor={
        picked?.party
          ? {
              open: editingCustomer,
              ledger: picked,
              setLedger: (ledger) => setCustomer({ kind: "ledger", ledger }),
              close: () => setEditingCustomer(false),
              hold: { kept: customerEdit, keep: setCustomerEdit },
              // a dispatch on an order: the order's customer, their name and phone not changed here
              fixedPersonal: !!order?.customer.partyId,
              // Edit details: in a popup card
              popup: true,
            }
          : null
      }
      // one with no address: the goods need somewhere to go
      noAddress={picked?.party && !picked.party.city ? t("noAddress") : null}
      form={
        customer?.kind === "party" &&
        (kind === "cash" ? (
          // someone new, for cash: the buyer's details
          <CashBuyer />
        ) : (
          // someone new, on credit: a new customer's details
          <PartyFields
            draft={newParty}
            onChange={(patch) => setNewParty((d) => ({ ...d, ...patch }))}
            tried={tried}
            strict
            asksRemarks={false}
            onAddressesOpen={() => setTried(false)}
            onlyPhone={!!matched}
            rows
            phoneFirst
          />
        ))
      }
      // someone new: "New party" with Change over their details (none for an order's buyer: the order's)
      newPartyCard={customer?.kind === "party"}
      onNewChange={orderBuyer ? null : () => setCustomer(null)}
      // someone new, back on the stage with their details complete: shown as picked
      newDone={
        customer?.kind === "party"
          ? kind === "cash"
            ? {
                complete: complete.customer,
                face: {
                  name: buyerName || "–",
                  shortName: null,
                  types: ["customer"],
                  phone: buyerPhone || null,
                  city: (addresses.find((a) => a.isDefault) ?? addresses[0])?.city || null,
                },
                // Edit: the two-part popup card
                popup: {
                  initial: { ...emptyDraft(), name: buyerName, phone: buyerPhone, email: buyerEmail, addresses },
                  needed: buyerNeeded,
                  onSave: (d) => {
                    setBuyerName(d.name);
                    setBuyerPhone(d.phone);
                    setBuyerEmail(d.email);
                    setAddresses(d.addresses);
                  },
                },
              }
            : {
                complete: complete.customer,
                face: {
                  name: newParty.name,
                  shortName: newParty.shortName || null,
                  types: ["customer"],
                  phone: newParty.phone || null,
                  city: newParty.addresses[0]?.city || null,
                },
                // Edit: the two-part popup card, with their short name and PAN
                popup: { initial: newParty, needed: true, asksShortName: true, asksPan: true, onSave: setNewParty },
              }
          : null
      }
      match={
        customer?.kind === "party" && matched
          ? {
              ledger: matched,
              onUse: () => setCustomer({ kind: "ledger", ledger: matched }),
              onChangePhone: () =>
                kind === "cash" ? setBuyerPhone("") : setNewParty((d) => ({ ...d, phone: "" })),
            }
          : null
      }
    />
  );
}

// for cash: the buyer on the customer form (as a new customer's and a saved one's Edit), with no short name or PAN;
// the name and phone optional below ₹50,000 taxable value and needed from it. Kept on the sale and its invoice only,
// never saved as a party. A phone one of ours has shows them, with Use. An order's buyer has the order's name and
// phone shown (never typed), then their address (our place of business, until changed)
function CashBuyer({ onChange }: { onChange?: () => void }) {
  const {
    complete,
    buyerName,
    setBuyerName,
    buyerPhone,
    setBuyerPhone,
    buyerEmail,
    setBuyerEmail,
    buyerNeeded,
    addresses,
    setAddresses,
    tried,
    setTried,
    orderBuyer,
    matched,
    setCustomer,
  } = useSaleEntry();
  // a walk-in (on its own, no search) back on the stage complete: shown as a picked party, with Edit and Change
  const [formOpen] = useState(() => !(onChange && complete.customer));
  const [editOpen, setEditOpen] = useState(false);
  if (orderBuyer) return <OrderBuyer />;
  const billing = addresses.find((a) => a.isDefault) ?? addresses[0];
  // the buyer's details as the customer form takes them (only what the sale keeps is read back)
  const draft: PartyDraft = {
    ...emptyDraft(),
    name: buyerName,
    phone: buyerPhone,
    email: buyerEmail,
    addresses,
  };
  // (Edit: their details in the two-part popup card, as an edited sale's)
  if (onChange && complete.customer && !formOpen)
    return (
      <>
      <PickedCard onEdit={() => setEditOpen(true)} onChange={onChange}>
        <PartyFace
          name={buyerName || "–"}
          shortName={null}
          types={["customer"]}
          phone={buyerPhone || null}
          city={billing?.city || null}
          scrollChips
        />
      </PickedCard>
      {editOpen && (
        <WalkInEditPopup
          initial={draft}
          needed={buyerNeeded}
          onSave={(d) => {
            setBuyerName(d.name);
            setBuyerPhone(d.phone);
            setBuyerEmail(d.email);
            setAddresses(d.addresses);
            setEditOpen(false);
          }}
          onClose={() => setEditOpen(false)}
        />
      )}
      </>
    );
  return (
    <div className="flex flex-col gap-4">
      <PartyFields
        draft={draft}
        onChange={(patch) => {
          if (patch.name !== undefined) setBuyerName(patch.name);
          if (patch.phone !== undefined) setBuyerPhone(patch.phone);
          if (patch.email !== undefined) setBuyerEmail(patch.email);
          if (patch.addresses) setAddresses(patch.addresses);
        }}
        tried={tried}
        strict
        asksRemarks={false}
        asksShortName={false}
        asksPan={false}
        phoneOptional={!buyerNeeded}
        nameOptional={!buyerNeeded}
        onAddressesOpen={() => setTried(false)}
        onlyPhone={!!matched}
        rows
        phoneFirst
      />
      {/* a walk-in's phone one of ours has (under the search, the stage shows it): Use makes it their sale */}
      {onChange && matched && (
        <MatchBox
          ledger={matched}
          onUse={() => {
            onChange();
            setCustomer({ kind: "ledger", ledger: matched });
          }}
          onChangePhone={() => setBuyerPhone("")}
        />
      )}
    </div>
  );
}

// an order's buyer (kept by name): the order's name and phone shown (never typed; an older order without a phone asks
// it, optional below ₹50,000), then their address
function OrderBuyer() {
  const {
    t,
    buyerName,
    setBuyerName,
    buyerPhone,
    setBuyerPhone,
    phoneOk,
    buyerNeeded,
    addresses,
    setAddresses,
    tried,
    setTried,
    order,
  } = useSaleEntry();
  const fixedPhone = !!order?.customer.phone;
  return (
    <AddressOnlyView
      personal={
        <PersonalRows
          name={buyerName}
          setName={setBuyerName}
          phone={buyerPhone}
          setPhone={setBuyerPhone}
          nameFixed
          phoneFixed={fixedPhone}
          nameRequired={buyerNeeded}
          phoneRequired={buyerNeeded}
          nameBad={tried && buyerNeeded && buyerName.trim() === ""}
          phoneBad={
            /^[0-5]/.test(buyerPhone) || (tried && (!phoneOk || (buyerNeeded && buyerPhone === "")))
          }
          phoneBadText={t("phoneBad")}
          phoneLabel={t("phone")}
        />
      }
      addresses={addresses}
      setAddresses={setAddresses}
      tried={tried}
      setTried={setTried}
      // (under the search: the party card shows them once complete)
      complete={false}
    />
  );
}
