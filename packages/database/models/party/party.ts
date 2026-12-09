// party.ts

import { sql } from "drizzle-orm";
import { boolean, index, numeric, pgEnum, pgTable, text, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";

import { timestamps } from "../../utils/common/column-type";

// what a party is to us; a party can be several at once (types). customer_supplier is kept only for the old `type`
// column and is never used in types (a customer and supplier has both)
export const partyTypeEnum = pgEnum("party_type", ["customer", "supplier", "customer_supplier", "landlord", "lender", "agent", "employee", "transporter"]);

export const partiesTable = pgTable(
  "parties",
  {
    id: uuid("id")
      .primaryKey()
      .defaultRandom(),

    name: varchar("name", { length: 150 })
      .notNull(),

    // the short name the business uses for a party ("Sri Ramswamy Traders" → "SRT"), in capitals; when there is one
    // it is the ledger's name and what lists and ledgers show. Optional (a party added from a sale or purchase must
    // have one); without it the ledger goes by the full name
    shortName: varchar("short_name", { length: 20 }),

    // replaced by types (copied into them when the API starts); only a landlord still fills it in, for the phone
    // rule below, until it's dropped
    type: partyTypeEnum("type"),

    // what the party is to us, any of customer, supplier, employee (their pay details in employees), landlord, lender
    // (a person who lends to us) and agent (a broker); none for anyone else. They decide where its one ledger sits (one
    // net balance for everything between us): customer and supplier → Customers & suppliers, customer → Customers,
    // supplier → Suppliers, else employee → Employees, landlord → Rent payable, lender → Lenders, agent → Agents, none
    // → Others. Its dues keep each loan, sale and purchase apart
    types: partyTypeEnum("types").array().notNull().default(sql`'{}'::party_type[]`),

    countryCode: varchar("country_code", {
      length: 5
    }).default("+91").notNull(),

    phone: varchar("phone", { length: 20 }),

    email: varchar("email", { length: 254 }),

    pan: varchar("pan", { length: 10 }),

    // a transporter with 10 or fewer goods carriages who gave their PAN and a declaration: no TDS on transport
    // (section 194C(6))
    transportDeclaration: boolean("transport_declaration").notNull().default(false),

    isActive: boolean("is_active")
      .notNull()
      .default(true),

    remarks: text("remarks"),

    // an agent's commission, in percent (0 to 100, two decimals); null for anyone else or when not given
    commissionPercent: numeric("commission_percent", { precision: 5, scale: 2 }),

    ...timestamps,
  },
  (table) => [
    // two parties can't share a short name
    uniqueIndex("parties_short_name_unique").on(table.shortName),

    // one phone, one party (a party may have none); it's also how a party is found first. Landlords are counted apart,
    // as someone who is also a customer or supplier has a separate party with the same phone
    // (on the old type column, which a landlord still fills in, until it's dropped)
    uniqueIndex("parties_phone_unique").on(table.phone).where(sql`${table.type} IS DISTINCT FROM 'landlord'`),
    uniqueIndex("parties_landlord_phone_unique").on(table.phone).where(sql`${table.type} = 'landlord'`),

    // finding a party by a name like the one typed, misspelt or not (trigrams; needs the pg_trgm extension)
    index("parties_name_trgm_idx").using("gin", sql`lower(${table.name}) gin_trgm_ops`),
  ],
);

export type PartiesType = typeof partiesTable.$inferSelect;
export type InsertPartiesType = typeof partiesTable.$inferInsert;

