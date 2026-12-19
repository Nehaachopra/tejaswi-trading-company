import { z } from "zod";

import { PHONE_PATTERN, stateCodeModel, updatePartyInputModel } from "../party/model";
import { newBankUpiIdsModel, newUpisFit } from "../bank/new-upi";
import { moreBankPartModel } from "../payment/model";
import { productGroupModel } from "../product/model";
import { saleAddressInputModel, saleLineInputModel } from "./model";

const idModel = z.string().uuid();
const rupeesModel = z.number().min(0).max(9_999_999_999_999).multipleOf(0.01);

// a sale edited (the admin's): its items (each one kept, quantities only up, prices free), charges and cash discount,
// the day (within its month), where it goes, vehicle and remarks. The customer and cash or credit stay. What the edit leaves (the new total less what was paid towards the bill)
// is settled by `kind`: cash takes any amount now (past all that's due, an advance; a walk-in all of it, or it's
// refunded when the bill went down), credit leaves it owed (or as
// their advance)
export const editSaleInputModel = z
  .object({
    transactionId: idModel,
    saveKey: z.string().uuid().nullable().default(null),
    // the sale as the form has it (its `seen`): edited by someone else meanwhile, this save is refused
    seen: z.string().max(64).nullable().default(null),
    // the customer's details changed in the edit: saved with it, never before
    customerEdit: updatePartyInputModel.nullable().default(null),
    // the customer's balance as the screen showed it (₹, owed +, advance −): changed meanwhile, the edit is refused
    customerBalanceSeen: z.number().nullable().default(null),
    dateTime: z.coerce.date(),
    lines: z.array(saleLineInputModel).min(1, "Add an item.").max(100),
    discount: rupeesModel.default(0),
    transportCharges: rupeesModel.default(0),
    packingCharges: rupeesModel.default(0),
    loadingCharges: rupeesModel.default(0),
    // as it was saved: an edit never changes it
    kind: z.enum(["cash", "credit"]),
    // cash: what's received now (or refunded, a walk-in's bill gone down), in cash and bank accounts
    cashAmount: rupeesModel.default(0),
    bankParts: z.array(moreBankPartModel).max(5).default([]),
    // a UPI ID the admin typed for an account it came into by UPI that had none: added to that account with it
    bankUpiIds: newBankUpiIdsModel,
    // cash, to a saved customer: they deducted TDS from what they paid (the law's rate), with it what's received and the
    // TDS come to, as typed (the TDS then takes a paisa of rounding), and an advance of theirs set off against the bill
    tdsDeducted: z.boolean().default(false),
    settleAmount: rupeesModel.nullable().default(null),
    advanceSetOff: z.boolean().default(false),
    // credit: days until it's due (none: no set period)
    creditPeriodDays: z.number().int().min(0).max(365).nullable().default(null),
    // a walk-in's name, phone (a mobile, or a landline with its STD code) and email, as on a new sale
    buyer: z
      .object({
        name: z.string().trim().max(150).regex(/^[a-zA-Z ]*$/, "A name has only letters and spaces.").default(""),
        phone: z
          .string()
          .trim()
          .refine((v) => v === "" || PHONE_PATTERN.test(v), "A 10-digit mobile, or a landline with its STD code.")
          .default(""),
        email: z
          .string()
          .trim()
          .max(254)
          .refine((v) => v === "" || z.string().email().safeParse(v).success, "That isn't a valid email.")
          .default(""),
      })
      .nullable()
      .default(null),
    // with a walk-in's details: where it's billed and where it goes
    billToAddress: saleAddressInputModel.nullable().default(null),
    shipTo: z.object({ address: saleAddressInputModel }).nullable().default(null),
    vehicleNumber: z
      .string()
      .trim()
      .toUpperCase()
      .max(15)
      .regex(/^[A-Z0-9]*$/, "A vehicle number has only letters and digits.")
      .transform((v) => (v === "" ? null : v))
      .nullable()
      .default(null),
    // (kept on its transaction too, which holds 100)
    remarks: z.string().trim().max(100).nullable().default(null),
  })
  .refine((s) => new Set(s.lines.map((l) => l.productId)).size === s.lines.length, { message: "Each pack size once.", path: ["lines"] })
  .refine((s) => new Set(s.bankParts.map((b) => b.bankDetailsId)).size === s.bankParts.length, { message: "An account is in twice.", path: ["bankParts"] })
  .refine((s) => newUpisFit(s.bankUpiIds, (id) => s.bankParts.some((b) => b.bankDetailsId === id && b.mode === "upi")), {
    message: "A UPI ID is only added to an account it came into by UPI, once.",
    path: ["bankUpiIds"],
  })
  .refine((s) => s.kind === "cash" || (s.cashAmount === 0 && s.bankParts.length === 0), { message: "Credit takes no money now.", path: ["cashAmount"] })
  .refine((s) => s.kind === "credit" || s.creditPeriodDays === null, { message: "Only credit has a credit period.", path: ["creditPeriodDays"] });

export type EditSaleInputModel = z.infer<typeof editSaleInputModel>;

// an address as the edit form starts from it: one of the customer's saved ones, or typed (plain fields: an output
// can't carry the input's trims and transforms)
const typedPlaceModel = z.object({
  addressLine1: z.string(),
  landmark: z.string(),
  city: z.string(),
  district: z.string(),
  state: z.string(),
  stateCode: stateCodeModel,
  postalCode: z.string(),
  gstin: z.string().nullable(),
});
const placeModel = z.union([z.object({ addressId: idModel }), z.object({ address: typedPlaceModel })]);

// a sale as the edit form opens it: what it was saved with, what was paid towards it (and how it came in), and why it
// can't be edited, if it can't
export const saleForEditModel = z.object({
  transactionId: idModel,
  assignedId: z.string(),
  dateTime: z.date(),
  kind: z.enum(["cash", "credit"]),
  // credit: days until it's due, as saved (none: no set period)
  creditPeriodDays: z.number().int().nullable(),
  // the customer (a walk-in: none, with the name, phone and email typed)
  customer: z.object({ ledgerId: idModel, partyId: idModel, name: z.string() }).nullable(),
  buyer: z.object({ name: z.string(), phone: z.string(), email: z.string() }).nullable(),
  saleOrderId: idModel.nullable(),
  lines: z.array(
    z.object({
      productId: idModel,
      quantity: z.number().int(),
      rateBeforeGst: z.number(),
      // the GST % it was sold at (the product's may have changed since)
      gstRate: z.number(),
      godowns: z.array(z.object({ godownId: idModel, quantity: z.number().int() })),
    }),
  ),
  discount: z.number(),
  transportCharges: z.number(),
  packingCharges: z.number(),
  loadingCharges: z.number(),
  billTo: placeModel.nullable(),
  shipTo: placeModel,
  vehicleNumber: z.string().nullable(),
  remarks: z.string().nullable(),
  total: z.number(),
  // paid towards this bill so far: a customer's settled on it, a walk-in's received
  paid: z.number(),
  // how the money came in when it was saved and since (each edit's), for Amount paid ›
  received: z.object({
    cash: z.number(),
    tds: z.number(),
    banks: z.array(z.object({ bankName: z.string(), last4: z.string(), mode: z.string(), amount: z.number() })),
    // a customer's: an advance set off against the bill when it was saved, and each later receipt's part of it
    setOff: z.number(),
    receipts: z.array(z.object({ assignedId: z.string(), amount: z.number() })),
  }),
  // returns still in place: the items that can't change and why (refunded, or a replacement still pending), and the
  // first return's day (the date can't move past it; none: null)
  lockedLines: z.array(z.object({ productId: idModel, why: z.enum(["refunded", "pending"]) })),
  firstReturnDate: z.string().nullable(),
  // a return's replacement (an exchange's sale, or packs replaced later going out): never edited
  editBlockedBy: z.enum(["cancelled", "gstFiled", "replacement", "returned"]).nullable(),
  // its items since deleted from the products, to show them
  deletedProducts: z.array(productGroupModel),
  // the sale as it stands, in one text (sent back with the save), and its last edit
  seen: z.string(),
  lastEdit: z.object({ at: z.date(), byName: z.string() }).nullable(),
});

export type SaleForEditModel = z.infer<typeof saleForEditModel>;
