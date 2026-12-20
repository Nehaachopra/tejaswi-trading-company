import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { upiFormatOk } from "../bank/upi-handles";

import { amountModel, ledgerBalanceModel, savedOpeningBalanceModel, sideModel } from "../accounts/model";

const idModel = z.string().uuid();

// what a party is to us; a party can be several at once (none for anyone else)
export const partyRoleModel = z.enum(["customer", "supplier", "employee", "landlord", "lender", "agent"]);

export type PartyRoleModel = z.infer<typeof partyRoleModel>;

// the roles picked on a party's form (a landlord is added in Entities → Landlords)
export const pickedRoleModel = z.enum(["customer", "supplier", "employee", "lender", "agent"]);

// a party's types as stored, in a fixed order (the old customer_supplier never appears in them)
const ROLE_ORDER: PartyRoleModel[] = ["customer", "supplier", "employee", "landlord", "lender", "agent"];
export const rolesOf = (types: readonly string[]): PartyRoleModel[] => ROLE_ORDER.filter((r) => types.includes(r));

// the sub-group a party's one ledger sits under, by its types: customer and supplier → where it already is, Debtors or
// Creditors (whichever came first: a customer who later sells to us stays a debtor, a supplier who later buys from us a
// creditor; made with both at once: Debtors), customer → Debtors, supplier → Creditors, else employee → Employees,
// landlord → Rent payable, lender → Lenders, agent → Agents, none → Others
export function masterOfRoles(types: readonly PartyRoleModel[], now: string | null = null) {
  if (types.includes("customer") && types.includes("supplier")) return now === "creditors" ? ("creditors" as const) : ("debtors" as const);
  if (types.includes("customer")) return "debtors" as const;
  if (types.includes("supplier")) return "creditors" as const;
  if (types.includes("employee")) return "employees" as const;
  if (types.includes("landlord")) return "rentPayable" as const;
  if (types.includes("lender")) return "lenders" as const;
  if (types.includes("agent")) return "agents" as const;
  return "parties" as const;
}

// the GST state codes (the first two digits of a GSTIN)
export const stateCodeModel = z.enum([
  "01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12", "13", "14", "15", "16", "17", "18", "19", "20",
  "21", "22", "23", "24", "26", "27", "29", "30", "31", "32", "33", "34", "35", "36", "37", "38", "97", "99",
]);

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .default(null);

export const GSTIN_PATTERN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

// the most a money column holds
const MONEY_MAX = 9_999_999_999_999;

// one address (line 1 may be empty; the town, district, state and PIN may not); lengths follow party_addresses: label 100, lines 200, landmark 150, city, district and state 100,
// PIN 6, GSTIN 15. A GSTIN's first two digits are the state's code
export const partyAddressInputModel = z
  .object({
    // an existing address being kept or changed; none for a new one
    id: idModel.optional(),
    label: optionalText(100),
    addressType: z.enum(["billing", "shipping", "both", "registered"]).default("both"),
    addressLine1: z.string().trim().max(200).default(""),
    addressLine2: optionalText(200),
    landmark: optionalText(150),
    city: z.string().trim().min(1).max(100).regex(/^[a-zA-Z0-9 .-]*$/, "A town has only letters, spaces, - and ."),
    district: z.string().trim().min(1).max(100).regex(/^[a-zA-Z0-9 .-]*$/, "A district has only letters, spaces, - and ."),
    state: z.string().trim().min(1).max(100),
    stateCode: stateCodeModel,
    postalCode: z.string().trim().regex(/^\d{6}$/, "A PIN code is 6 digits."),
    gstin: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^$|^.{15}$/, "A GSTIN is 15 characters.")
      .refine((v) => v === "" || GSTIN_PATTERN.test(v), "That isn't a valid GSTIN.")
      .transform((v) => (v === "" ? null : v))
      .nullable()
      .default(null),
    isDefault: z.boolean().default(false),
  })
  .refine((a) => !a.gstin || a.gstin.slice(0, 2) === a.stateCode, { path: ["gstin"], message: "The GSTIN belongs to another state." });

export type PartyAddressInputModel = z.infer<typeof partyAddressInputModel>;

// a party's addresses (up to 10): the same place twice (line 1, landmark, town, district, PIN and state, capitals
// aside) is one address, so it's refused
const placeKey = (a: PartyAddressInputModel) => [a.addressLine1, a.landmark, a.city, a.district, a.postalCode, a.stateCode].map((v) => (v ?? "").trim().toLowerCase()).join("|");
export const partyAddressesInputModel = z
  .array(partyAddressInputModel)
  .max(10)
  .refine((all) => new Set(all.map(placeKey)).size === all.length, "That address is in twice.")
  .default([]);

// the party itself; lengths follow parties: name 150, short name 20, phone 20, email 254, PAN 10. The short name
// ("SRT" for Sri Ramswamy Traders) is kept in capitals and is what ledgers and lists show
export const shortNameModel = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9 &.-]{0,19}$/, "Up to 20 letters or digits (spaces, & . - allowed).");

// the short name is optional (without one the ledger goes by the full name); a sale or purchase that adds a party
// asks for it. The type is never typed in: the transactions set it
// a party's phone: a mobile (10 digits, starting 6-9) or a landline with its STD code (starting 0, 11 or 12 digits);
// every party has one, and no two share it
export const PHONE_PATTERN = /^([6-9]\d{9}|0\d{10,11})$/;

export const partyDetailsInputModel = z.object({
  // a full name: English letters and spaces only (the short name may have digits: "SRT2")
  name: z
    .string()
    .trim()
    .min(1)
    .max(150)
    .regex(/^[a-zA-Z ]*$/, "A name has only letters and spaces."),
  shortName: shortNameModel.nullable().default(null),
  phone: z.string().trim().regex(PHONE_PATTERN, "A 10-digit mobile, or a landline with its STD code."),
  email: z
    .string()
    .trim()
    .max(254)
    .refine((v) => v === "" || z.string().email().safeParse(v).success, "That isn't a valid email.")
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .default(null),
  pan: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^$|^[A-Z]{5}\d{4}[A-Z]$/, "A PAN looks like ABCDE1234F.")
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .default(null),
  remarks: optionalText(500),
  // an agent's commission in percent: 0 to 100, at most two decimals; kept only while the party is an agent
  commissionPercent: z
    .number()
    .min(0)
    .max(100)
    .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, "At most two decimals.")
    .nullable()
    .default(null),
  // a small transporter's declaration (10 or fewer goods carriages, PAN given): no TDS on its transport
  transportDeclaration: z.boolean().default(false),
});

export type PartyDetailsInputModel = z.infer<typeof partyDetailsInputModel>;

// the details as saved; `needsShortName` when the party is added from a sale or purchase
export function settledDetails<T extends { shortName: string | null }>(d: T, needsShortName = false): T {
  if (needsShortName && !d.shortName) throw new TRPCError({ code: "BAD_REQUEST", message: "A party added from a sale or purchase needs a short name." });
  return d;
}

// what was paid this financial year outside this website, with the TDS taken from it; it counts towards TDS limits
export const partyPaidBeforeModel = z
  .object({ balance: z.number().nonnegative().max(MONEY_MAX), tds: z.number().nonnegative().max(MONEY_MAX) })
  .refine((p) => p.tds <= p.balance, { path: ["tds"], message: "TDS can't be more than the balance." });

// a new party with its addresses (up to 10); its opening balance is set on the Opening balances page. Left out, what
// was paid before stays as it is
// a UPI ID a party is paid on: name@handle, lowercase, up to 255 (party_upi_ids)
export const partyUpiIdModel = z
  .string()
  .trim()
  .toLowerCase()
  .max(255)
  .refine(upiFormatOk, "A UPI ID looks like name@bank.");

// an employee's pay: monthly salary, the day of the month it falls due, and when they joined (never after today)
export const employmentInputModel = z.object({
  monthlySalary: z.number().positive().max(9_999_999_999_999).multipleOf(0.01),
  payDay: z.number().int().min(1).max(31),
  joiningDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine((d) => d <= new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date()), "The joining date can't be after today."),
});

export type EmploymentInputModel = z.infer<typeof employmentInputModel>;

export const createPartyInputModel = z.object({
  details: partyDetailsInputModel,
  // what they are to us, any of customer, supplier, employee, lender and agent (none for anyone else)
  types: z.array(pickedRoleModel).max(5).default([]).transform((t) => [...new Set(t)]),
  // an employee's pay; sent with the employee type (left out, the saved one stays)
  employment: employmentInputModel.nullable().optional(),
  addresses: partyAddressesInputModel,
  paidBefore: partyPaidBeforeModel.optional(),
  // the UPI ID they're paid on (one for now; the table takes more); left out, the saved one stays as it is
  upiIds: z
    .array(partyUpiIdModel)
    .max(1, "One UPI ID for now.")
    .refine((ids) => new Set(ids).size === ids.length, "That UPI ID is in twice.")
    .optional(),
});

export type CreatePartyInputModel = z.infer<typeof createPartyInputModel>;

// someone paid under a head where a phone isn't needed (legal and professional fees): the same, with the phone optional
export const createPayeeInputModel = createPartyInputModel.extend({
  details: partyDetailsInputModel.extend({
    phone: z
      .string()
      .trim()
      .refine((v) => v === "" || PHONE_PATTERN.test(v), "A 10-digit mobile, or a landline with its STD code.")
      .transform((v) => (v === "" ? null : v))
      .nullable()
      .default(null),
  }),
});

export type CreatePayeeInputModel = z.infer<typeof createPayeeInputModel>;

// the opening balance on 1 April, as Entities' popups ask it
export const partyOpeningInputModel = z.object({ amount: amountModel, side: sideModel });

// a party added in Entities: the same, with its opening balance (left out or null: none)
export const newPartyInputModel = createPayeeInputModel.extend({ openingBalance: partyOpeningInputModel.nullable().optional() });

export type NewPartyInputModel = z.infer<typeof newPartyInputModel>;

// the full set of addresses replaces the old one: kept ones carry their id, new ones none, and the ones left out
// are retired (kept for the sales and purchases that used them); the phone is optional, as on a new one
export const updatePartyInputModel = createPayeeInputModel.extend({
  id: idModel,
  // the opening balance on 1 April (null takes it off); left out, it stays as it is
  openingBalance: partyOpeningInputModel.nullable().optional(),
});

export type UpdatePartyInputModel = z.infer<typeof updatePartyInputModel>;

export const partyIdInputModel = z.object({ id: idModel });

export type PartyIdInputModel = z.infer<typeof partyIdInputModel>;

// the lists: by a type (a party with several shows under each; "none" for those with none), or by the sub-group its
// ledger sits in (the Accounts pages); active only unless asked, and a search over name and phone
export const listPartiesInputModel = z.object({
  type: z.enum(["customer", "supplier", "employee", "landlord", "lender", "agent", "none"]).optional(),
  master: z.enum(["debtors", "creditors", "parties"]).optional(),
  includeInactive: z.boolean().default(false),
  search: z.string().trim().max(150).default(""),
});

export type ListPartiesInputModel = z.infer<typeof listPartiesInputModel>;

export const setPartyActiveInputModel = z.object({ id: idModel, isActive: z.boolean() });

// a PIN code already saved on an address: its town, district and state, to fill a new address with
// before a party is added or renamed: others with the same name in the same town (to confirm it isn't the same one
// again), and whether its short name is free, with the first free one like it ("ST" taken → "ST2")
export const partyNameCheckInputModel = z.object({
  name: z.string().trim().max(150).default(""),
  city: z.string().trim().max(100).default(""),
  shortName: z.string().trim().toUpperCase().max(20).default(""),
  // a phone to find its owner by (a landlord's phone is counted apart, so only others' count)
  phone: z.string().trim().max(20).default(""),
  // the party being edited, which doesn't clash with itself
  exceptId: idModel.nullable().default(null),
});

export type PartyNameCheckInputModel = z.infer<typeof partyNameCheckInputModel>;

export const partyNameCheckModel = z.object({
  // each with its ledger (Use them picks it) and types (shown as a pick shows them)
  sameInTown: z.array(z.lazy(() => partyFoundModel)),
  // who already has the phone, and the short name, asked about (null when nobody, or none asked)
  phoneOwner: z.lazy(() => partyFoundModel).nullable(),
  shortNameOwner: z.lazy(() => partyFoundModel).nullable(),
  shortNameTaken: z.boolean(),
  freeShortName: z.string(),
});

export type PartyNameCheckModel = z.infer<typeof partyNameCheckModel>;

// a party found by a check, as a pick shows it, with its ledger (Use them picks it)
export const partyFoundModel = z.object({
  partyId: z.string().uuid(),
  ledgerId: z.string().uuid(),
  name: z.string(),
  shortName: z.string().nullable(),
  phone: z.string().nullable(),
  city: z.string().nullable(),
  types: z.array(partyRoleModel),
});

export const pinPlaceInputModel = z.object({ postalCode: z.string().trim().regex(/^\d{6}$/, "A PIN code is 6 digits.") });

export type PinPlaceInputModel = z.infer<typeof pinPlaceInputModel>;

export const pinPlaceModel = z
  .object({ city: z.string(), district: z.string(), state: z.string(), stateCode: stateCodeModel })
  .nullable();

export type PinPlaceModel = z.infer<typeof pinPlaceModel>;

// a town already on a saved address: the PIN used with it most, to fill a new address with when no PIN is typed
export const townPinInputModel = z.object({ city: z.string().trim().min(1).max(100) });

export type TownPinInputModel = z.infer<typeof townPinInputModel>;

export const townPinModel = z.object({ postalCode: z.string(), district: z.string(), state: z.string(), stateCode: stateCodeModel }).nullable();

export type TownPinModel = z.infer<typeof townPinModel>;

export type SetPartyActiveInputModel = z.infer<typeof setPartyActiveInputModel>;

export const partyAddressModel = z.object({
  id: idModel,
  label: z.string().nullable(),
  addressType: z.enum(["billing", "shipping", "both", "registered"]),
  addressLine1: z.string(),
  addressLine2: z.string().nullable(),
  landmark: z.string().nullable(),
  city: z.string(),
  district: z.string(),
  state: z.string(),
  stateCode: stateCodeModel,
  postalCode: z.string(),
  gstin: z.string().nullable(),
  isDefault: z.boolean(),
});

// a row in a party list: who, how to reach them, where (the default address's city), and the balance
export const partySummaryModel = z.object({
  id: idModel,
  ledgerId: idModel,
  name: z.string(),
  shortName: z.string().nullable(),
  // what it is to us: any of customer, supplier, landlord, lender, agent (none for anyone else)
  types: z.array(partyRoleModel),
  phone: z.string().nullable(),
  city: z.string().nullable(),
  gstin: z.string().nullable(),
  isActive: z.boolean(),
  // we have given it a loan (open or settled): it shows under Borrowers
  borrower: z.boolean(),
  // its ledger sits in Creditors (a customer and supplier is in Debtors or Creditors, whichever it was first)
  inCreditors: z.boolean(),
  balance: ledgerBalanceModel,
});

export type PartySummaryModel = z.infer<typeof partySummaryModel>;

// one party in full: its details, addresses, opening balance, and what's still pending with it
export const partyModel = partySummaryModel.extend({
  // an employee's pay (null for anyone else)
  employment: z.object({ monthlySalary: z.number(), payDay: z.number(), joiningDate: z.string() }).nullable(),
  countryCode: z.string(),
  email: z.string().nullable(),
  pan: z.string().nullable(),
  remarks: z.string().nullable(),
  // an agent's commission in percent (null when not given, or not an agent)
  commissionPercent: z.number().nullable(),
  transportDeclaration: z.boolean(),
  addresses: z.array(partyAddressModel),
  upiIds: z.array(z.string()),
  // this financial year's, null when none was typed
  paidBefore: z.object({ balance: z.number(), tds: z.number() }).nullable(),
  openingBalance: savedOpeningBalanceModel.nullable(),
  // whether anything besides the opening balance has been posted
  hasEntries: z.boolean(),
  insights: z.object({
    // transactions with this party (its opening balance and cancelled ones aside)
    transactions: z.number().int(),
    // sale and purchase orders still waiting on it
    pendingOrders: z.number().int(),
    // how long money owed takes to be settled, in days: what a customer owes us until it is received, what we owe
    // a supplier until it is paid. Settled oldest first (no bill-wise matching), weighted by amount; null until
    // something has been settled
    averageDays: z.number().int().nullable(),
    // transactions a month, since its first one
    perMonth: z.number(),
  }),
});

export type PartyModel = z.infer<typeof partyModel>;
