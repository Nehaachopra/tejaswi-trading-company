import { z } from "zod";

import { partyAddressInputModel, partyAddressModel } from "../party/model";

const idModel = z.string().uuid();

// lengths follow the godowns table: name 20; letters, digits, spaces and . & - ("Godown 2", "K.R. Market")
const godownNameModel = z
  .string()
  .trim()
  .min(1)
  .max(20)
  .regex(/^[a-zA-Z0-9 .&-]+$/, "A godown's name has only letters, digits, spaces and . & -");

const rentModel = z.number().positive().max(9_999_999_999_999).multipleOf(0.01);

// where a godown is: a party's address without its name, use, GSTIN or default (the same parts, lengths and checks)
const part = partyAddressInputModel.shape;
export const godownAddressInputModel = z.object({
  addressLine1: part.addressLine1,
  addressLine2: part.addressLine2,
  landmark: part.landmark,
  city: part.city,
  district: part.district,
  state: part.state,
  stateCode: part.stateCode,
  postalCode: part.postalCode,
});

export const godownAddressModel = partyAddressModel.pick({
  addressLine1: true,
  addressLine2: true,
  landmark: true,
  city: true,
  district: true,
  state: true,
  stateCode: true,
  postalCode: true,
});

// a godown's own details, its address always whole; rented ones carry the rent and the landlord, owned ones carry neither
export const godownDetailsInputModel = z
  .object({
    godownName: godownNameModel,
    // left out, a saved one's type and deposit stay as they are
    type: z.enum(["godown", "office"]).optional(),
    address: godownAddressInputModel,
    ownership: z.enum(["rented", "owned"]).default("rented"),
    rent: rentModel.nullable().default(null),
    rentTimingInMonths: z.number().int().positive().max(12).nullable().default(null),
    // never a day still to come (a day's grace for India being ahead of the server's clock)
    usedFrom: z.coerce
      .date()
      .refine((d) => d.getTime() <= Date.now() + 86_400_000, "In use from can't be a day still to come.")
      .nullable()
      .default(null),
    landlordId: idModel.nullable().default(null),
    securityDeposit: rentModel.nullable().optional(),
  })
  .superRefine((g, ctx) => {
    if (g.ownership === "rented") {
      if (g.rent == null) ctx.addIssue({ code: "custom", path: ["rent"], message: "A rented godown needs its rent." });
      if (g.landlordId == null) ctx.addIssue({ code: "custom", path: ["landlordId"], message: "A rented godown needs its landlord." });
    }
  })
  // an owned godown keeps no rental details
  .transform((g) => (g.ownership === "owned" ? { ...g, rent: null, rentTimingInMonths: null, landlordId: null, securityDeposit: null } : g));

export type GodownDetailsInputModel = z.input<typeof godownDetailsInputModel>;

// the place a new landlord rents to us, typed in their popup in Others: a godown or an office (goods are kept in both),
// its monthly rent, how often it's paid, from when, and the security deposit. Saved as a rented godown with that landlord
export const rentedPlaceInputModel = z.object({
  type: z.enum(["godown", "office"]),
  name: godownNameModel,
  monthlyRent: rentModel,
  // picked from 1, 3, 6 or 12 months; a godown saved before may have another
  rentTimingInMonths: z.number().int().positive().max(120),
  usedFrom: z.coerce.date(),
  securityDeposit: rentModel.nullable().default(null),
});

export type RentedPlaceInputModel = z.input<typeof rentedPlaceInputModel>;

// a landlord's rented place as its Edit rent details shows it: the rent for a month (what's kept is per payment)
export const rentedPlaceModel = z.object({
  id: idModel,
  type: z.enum(["godown", "office"]),
  name: z.string(),
  monthlyRent: z.number().nullable(),
  rentTimingInMonths: z.number().int().nullable(),
  usedFrom: z.date().nullable(),
  securityDeposit: z.number().nullable(),
});

export type RentedPlaceModel = z.infer<typeof rentedPlaceModel>;

// the stock already sitting in a new godown, entered as it is added: whole packs per pack size.
// Quantities only; the stock's overall opening value comes later with the other opening balances
export const openingStockModel = z
  .array(z.object({ productId: idModel, quantity: z.number().int().positive().max(1_000_000) }))
  .max(2000)
  .refine((lines) => new Set(lines.map((l) => l.productId)).size === lines.length, "Each pack size can be listed once.")
  .default([]);

export const createGodownInputModel = z.object({ details: godownDetailsInputModel, openingStock: openingStockModel });

export type CreateGodownInputModel = z.input<typeof createGodownInputModel>;

// its details, and with them (from the Edit popup's switches) the main godown moving here and it being made inactive or
// active again; left out, neither changes
export const updateGodownInputModel = z.object({
  id: idModel,
  details: godownDetailsInputModel,
  makeMain: z.literal(true).optional(),
  isActive: z.boolean().optional(),
});

export type UpdateGodownInputModel = z.input<typeof updateGodownInputModel>;

export const setGodownActiveInputModel = z.object({ id: idModel, isActive: z.boolean() });

export type SetGodownActiveInputModel = z.infer<typeof setGodownActiveInputModel>;

export const listGodownsInputModel = z
  .object({ includeInactive: z.boolean().default(false) })
  .default({ includeInactive: false });

export type ListGodownsInputModel = z.infer<typeof listGodownsInputModel>;

// one godown in a list: everyone sees these
export const godownSummaryModel = z.object({
  id: idModel,
  godownName: z.string(),
  isActive: z.boolean(),
  // the main godown: returned items go into it
  isMain: z.boolean(),
  // pack sizes with stock in it, and whether its stock count is under way (shown as a tag; nothing is blocked)
  productCount: z.number().int(),
  beingCounted: z.boolean(),
  // who typed its last count, while it is being counted
  countingBy: z.string().nullable(),
  // owned or rented: a tag on its card
  ownership: z.enum(["rented", "owned"]),
  // a godown or an office (an office is tagged on its card)
  type: z.enum(["godown", "office"]),
});

export type GodownSummaryModel = z.infer<typeof godownSummaryModel>;

// a godown with its address and rental details, for the admin (no address: one saved before it was asked in parts)
export const godownModel = godownSummaryModel.extend({
  address: godownAddressModel.nullable(),
  rent: z.number().nullable(),
  rentTimingInMonths: z.number().int().nullable(),
  usedFrom: z.date().nullable(),
  landlordId: idModel.nullable(),
  type: z.enum(["godown", "office"]),
  securityDeposit: z.number().nullable(),
});

export type GodownModel = z.infer<typeof godownModel>;

export const godownIdInputModel = z.object({ id: idModel });

export type GodownIdInputModel = z.infer<typeof godownIdInputModel>;
