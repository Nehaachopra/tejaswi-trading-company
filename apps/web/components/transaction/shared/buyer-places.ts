import type { AddressDraft } from "../../account/party/party-fields";

// a cash buyer's typed address as the sale keeps it
const typedAddress = (a: AddressDraft) => ({
  addressLine1: a.addressLine1.trim(),
  landmark: a.landmark.trim(),
  city: a.city.trim(),
  district: a.district.trim(),
  state: a.state.trim(),
  stateCode: a.stateCode!,
  postalCode: a.postalCode,
  gstin: a.gstin.trim() || null,
});

// a cash buyer's addresses (as the customer form takes them), for a sale and its edit: billed at the default one, and
// sent to the first other one marked for shipping, else the same place
export function buyerPlaces(addresses: AddressDraft[]) {
  const typed = addresses.filter((a) => a.city.trim() !== "");
  const billAt = typed.find((a) => a.isDefault) ?? typed[0] ?? addresses[0]!;
  const shipAt =
    typed.find((a) => a !== billAt && a.addressType === "shipping") ??
    typed.find((a) => a !== billAt) ??
    billAt;
  return { billToAddress: typedAddress(billAt), shipTo: { address: typedAddress(shipAt) } };
}
