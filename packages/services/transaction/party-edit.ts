import { eq } from "@repo/database";
import { partiesTable, partyAddressesTable } from "@repo/database/schema";

import type { ActorModel } from "../accounts/model";
import type PartyService from "../party";
import type { UpdatePartyInputModel } from "../party/model";
import type { SaleAddressInputModel } from "../sale/model";
import type { Tx } from "../stock/engine";

// an address as a bill keeps it
export type BillPlace = {
  id: string | null;
  line1: string;
  line2: string | null;
  city: string;
  district: string;
  state: string;
  stateCode: SaleAddressInputModel["stateCode"];
  postalCode: string;
  gstin: string | null;
};

type Address = typeof partyAddressesTable.$inferSelect;
const asPlace = (a: Address): BillPlace => ({
  id: a.id,
  line1: a.addressLine1,
  line2: a.addressLine2,
  city: a.city,
  district: a.district,
  state: a.state,
  stateCode: a.stateCode as BillPlace["stateCode"],
  postalCode: a.postalCode,
  gstin: a.gstin,
});
const same = (a: BillPlace, b: BillPlace) => JSON.stringify(a) === JSON.stringify(b);

// a bill's customer or supplier with their details changed in the bill's edit: saved with it, in the same save. What
// the bill itself then reads: only what this edit changed (a change made elsewhere since the bill doesn't move it)
export async function editPartyOnBill(tx: Tx, parties: PartyService, edit: UpdatePartyInputModel, actor: ActorModel) {
  const read = async () => {
    const [party] = await tx.select().from(partiesTable).where(eq(partiesTable.id, edit.id));
    const addresses = await tx.select().from(partyAddressesTable).where(eq(partyAddressesTable.partyId, edit.id));
    return { party: party!, addresses };
  };
  const before = await read();
  await parties.updateIn(tx, edit, actor);
  const after = await read();
  const home = after.addresses.find((a) => a.isActive && a.isDefault);
  return {
    // their name, phone or email on the bill: as just changed, else as the bill has it
    detail: <S extends string | null>(field: "name" | "phone" | "email", saved: S) =>
      before.party[field] === after.party[field] ? saved : (after.party[field] as S),
    // an address on the bill: as just changed (taken off: their default one), else as the bill has it. A bill with none
    // gets their default
    place: <P extends BillPlace | null>(id: string | null, saved: P): P | BillPlace => {
      if (!saved) return home ? asPlace(home) : saved;
      const was = before.addresses.find((a) => a.id === id && a.isActive);
      if (!was) return saved;
      const now = after.addresses.find((a) => a.id === id && a.isActive) ?? home;
      return !now || same(asPlace(was), asPlace(now)) ? saved : asPlace(now);
    },
  };
}
