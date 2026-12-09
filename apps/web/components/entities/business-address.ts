import type { RouterOutputs } from "@repo/trpc/client";

import type { AddressDraft } from "../account/party/party-fields";

type Place = RouterOutputs["transactions"]["sale"]["placeOfBusiness"];

// an address filled from the business address on Settings (its name, use and GSTIN kept from `base`)
export const addressFromPlace = (place: Place, base: AddressDraft): AddressDraft => ({
  ...base,
  addressLine1: place.addressLine1,
  addressLine2: place.addressLine2,
  landmark: place.landmark,
  city: place.city,
  district: place.district,
  state: place.state,
  stateCode: place.stateCode as NonNullable<AddressDraft["stateCode"]>,
  postalCode: place.postalCode,
});
